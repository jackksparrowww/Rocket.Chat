import type { IMessage, IThreadMessage } from '@rocket.chat/core-typings';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import { roomsQueryKeys } from '../../../lib/queryKeys';
import { mutateThreadMessagesInfiniteData } from '../../../lib/utils/threadMessageUtils';
import { Messages } from '../../../stores';

export type AutoTranslateMessage = IMessage & { autoTranslateShowInverse?: boolean; autoTranslateFetching?: boolean };
type Modifier = (record: AutoTranslateMessage) => AutoTranslateMessage;

/**
 * Updates a message's auto-translate flags in every place the message can be rendered from.
 *
 * The main room reads messages out of the legacy `Messages` DocumentMapStore, while the thread
 * contextual bar renders the same messages from the React Query caches keyed at
 * `roomsQueryKeys.threadMessages` (replies) and `roomsQueryKeys.threadMainMessage` (the main
 * message). Mutating only the legacy store leaves the thread UI untouched, so the toggle is
 * applied to both surfaces here.
 */
export const useAutoTranslateMessageUpdate = () => {
	const updateMessages = Messages.useStore((state) => state.update);
	const queryClient = useQueryClient();

	return useCallback(
		(message: AutoTranslateMessage, modifier: Modifier) => {
			updateMessages((record) => record._id === message._id, modifier);

			const { rid } = message;
			if (!rid) {
				return;
			}

			if (message.tmid) {
				const queryKey = roomsQueryKeys.threadMessages(rid, message.tmid);
				if (!queryClient.getQueryData(queryKey)) {
					return;
				}

				mutateThreadMessagesInfiniteData(queryClient, queryKey, (messages) => {
					for (let index = 0; index < messages.length; index++) {
						if (messages[index]._id === message._id) {
							messages[index] = modifier(messages[index] as AutoTranslateMessage) as IThreadMessage;
						}
					}
				});
				return;
			}

			const queryKey = roomsQueryKeys.threadMainMessage(rid, message._id);
			if (!queryClient.getQueryData(queryKey)) {
				return;
			}

			queryClient.setQueryData<AutoTranslateMessage>(queryKey, (old) => (old ? modifier(old) : old));
		},
		[updateMessages, queryClient],
	);
};
