import { useDebouncedValue } from '@rocket.chat/fuselage-hooks';
import { useSetting, useUserPresence, useUser } from '@rocket.chat/ui-contexts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import type { PeerAutocompleteOptions } from '../components';
import { getExtensionFromInstanceContact } from '../providers/useMediaSession';
import { mediaCallQueryKeys } from '../utils/queryKeys';
import type { PeerInfo } from './definitions';
import { useMediaCallInstance } from './MediaCallInstanceContext';
import { useInstanceSnapshot } from './useInstanceSnapshot';

const PREFIX_FIRST_OPTION = 'rcx-first-option-';

export const isFirstPeerAutocompleteOption = (value: string) => {
	return value.startsWith(PREFIX_FIRST_OPTION);
};

const getFirstOption = (filter: string): PeerAutocompleteOptions => {
	return { value: `${PREFIX_FIRST_OPTION}${filter}`, label: filter, avatarUrl: '' };
};

const arePeerIdentityEqual = (
	a: { callId: string; peerUsername: string | undefined; peerExtension: string | undefined } | null,
	b: { callId: string; peerUsername: string | undefined; peerExtension: string | undefined } | null,
): boolean => {
	if (a === b) {
		return true;
	}
	if (!a || !b) {
		return false;
	}
	return a.callId === b.callId && a.peerUsername === b.peerUsername && a.peerExtension === b.peerExtension;
};

/**
 * Builds a stable string token that captures every input `getAutocompleteOptions` depends on
 * beyond the filter itself: the current user, the `forceSIPRouting` setting, and the current
 * call's peer identity (call id, username, extension). The token is used as part of the React
 * Query key so option sets computed for one call's peer are never served for a different call
 * on the same per-user session.
 */
const usePeerAutocompleteContext = (): string => {
	const { instance } = useMediaCallInstance();
	const user = useUser();
	const forceSIPRouting = useSetting('VoIP_TeamCollab_SIP_Integration_For_Internal_Calls');

	const peerIdentity = useInstanceSnapshot(
		instance,
		(inst) => {
			const state = inst?.getState();
			if (!state?.confirmed) {
				return null;
			}
			const { contact } = state.remoteParticipant;
			const peerUsername = contact && 'username' in contact ? contact.username : undefined;
			const peerExtension = contact ? getExtensionFromInstanceContact(contact) : undefined;
			return { callId: state.callId, peerUsername, peerExtension };
		},
		arePeerIdentityEqual,
	);

	return JSON.stringify({ username: user?.username, forceSIPRouting, peer: peerIdentity });
};

export const usePeerAutocomplete = (onSelectPeer: (peerInfo: PeerInfo) => void, peerInfo: PeerInfo | undefined) => {
	const { getAutocompleteOptions } = useMediaCallInstance();
	const [filter, setFilter] = useState('');

	const debouncedFilter = useDebouncedValue(filter, 400);

	const context = usePeerAutocompleteContext();

	const { data: options } = useQuery({
		queryKey: mediaCallQueryKeys.peerAutocomplete(context, debouncedFilter),
		queryFn: async () => {
			const options = await getAutocompleteOptions(debouncedFilter);

			// A result already reading exactly as the filter makes the dial option an indistinguishable duplicate of it.
			if (debouncedFilter.length > 0 && !options.some(({ label }) => label === debouncedFilter)) {
				return [getFirstOption(debouncedFilter), ...options];
			}

			return options;
		},
		placeholderData: keepPreviousData,
		initialData: [],
	});

	const status = useUserPresence(peerInfo && 'userId' in peerInfo ? peerInfo.userId : undefined);

	useEffect(() => {
		if (!peerInfo || !('status' in peerInfo) || !status?.status) {
			return;
		}

		if (status.status === peerInfo?.status) {
			return;
		}

		onSelectPeer({
			...peerInfo,
			status: status.status,
		});
	}, [status, peerInfo, onSelectPeer]);

	return {
		options,
		onChangeFilter: setFilter,
		onChangeValue: (value: string | string[]) => {
			if (Array.isArray(value)) {
				return;
			}

			if (isFirstPeerAutocompleteOption(value)) {
				onSelectPeer({ type: 'sip', number: value.replace(PREFIX_FIRST_OPTION, '') });
				return;
			}

			const localInfo = options.find((option) => option.value === value);

			if (!localInfo) {
				throw new Error(`Peer info not found for value: ${value}`);
			}

			onSelectPeer({
				type: 'user',
				userId: localInfo.value,
				displayName: localInfo.label,
				avatarUrl: localInfo.avatarUrl,
				status: localInfo.status,
			});
		},
		value: peerInfo && 'userId' in peerInfo ? peerInfo.userId : undefined,
		filter,
		onKeypadPress: (key: string) => setFilter((filter) => filter + key),
	};
};
