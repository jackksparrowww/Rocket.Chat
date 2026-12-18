import { UserStatus } from '@rocket.chat/core-typings';
import type { MediaSignalingSession } from '@rocket.chat/media-signaling';
import { mockAppRoot } from '@rocket.chat/mock-providers';
import { QueryClient } from '@tanstack/react-query';
import { renderHook, waitFor, act } from '@testing-library/react';

import type { PeerAutocompleteOptions } from '../components';
import MockedInstanceProvider from '../providers/MockedInstanceProvider';
import type { PeerInfo } from './definitions';
import { usePeerAutocomplete, isFirstPeerAutocompleteOption } from './usePeerAutocomplete';

jest.mock('@rocket.chat/ui-contexts', () => ({
	...jest.requireActual('@rocket.chat/ui-contexts'),
	useUserPresence: jest.fn(() => ({ _id: 'user1', status: 'online' as const })),
}));

jest.useFakeTimers();

const mockGetAutocompleteOptions = jest.fn();
const mockOnSelectPeer = jest.fn();

const appRoot = () =>
	mockAppRoot()
		.wrap((children) => <MockedInstanceProvider getAutocompleteOptions={mockGetAutocompleteOptions}>{children}</MockedInstanceProvider>)
		.build();

beforeEach(() => {
	jest.clearAllMocks();
});

describe('isFirstPeerAutocompleteOption', () => {
	it('should return true for values starting with prefix', () => {
		expect(isFirstPeerAutocompleteOption('rcx-first-option-test')).toBe(true);
	});

	it('should return false for values not starting with prefix', () => {
		expect(isFirstPeerAutocompleteOption('test')).toBe(false);
	});
});

describe('hook', () => {
	it('should initialize with empty filter and no value', () => {
		mockGetAutocompleteOptions.mockResolvedValue([]);

		const { result } = renderHook(() => usePeerAutocomplete(mockOnSelectPeer, undefined), {
			wrapper: appRoot(),
		});

		expect(result.current.filter).toBe('');
		expect(result.current.value).toBeUndefined();
	});

	it('should update filter when onChangeFilter is called', async () => {
		mockGetAutocompleteOptions.mockResolvedValue([]);

		const { result } = renderHook(() => usePeerAutocomplete(mockOnSelectPeer, undefined), {
			wrapper: appRoot(),
		});

		act(() => {
			result.current.onChangeFilter('test');
		});

		expect(result.current.filter).toBe('test');
	});

	it('should fetch autocomplete options', async () => {
		const mockOptions: PeerAutocompleteOptions[] = [
			{ value: 'user1', label: 'User 1', avatarUrl: '' },
			{ value: 'user2', label: 'User 2', avatarUrl: '' },
		];
		mockGetAutocompleteOptions.mockResolvedValue(mockOptions);

		const { result } = renderHook(() => usePeerAutocomplete(mockOnSelectPeer, undefined), {
			wrapper: appRoot(),
		});

		await waitFor(() => {
			expect(result.current.options).toEqual(mockOptions);
		});
	});

	it('should add first option when filter is not empty', async () => {
		const mockOptions: PeerAutocompleteOptions[] = [{ value: 'user1', label: 'User 1', avatarUrl: '' }];
		mockGetAutocompleteOptions.mockResolvedValue(mockOptions);

		const { result } = renderHook(() => usePeerAutocomplete(mockOnSelectPeer, undefined), {
			wrapper: appRoot(),
		});

		act(() => {
			result.current.onChangeFilter('123');
		});

		await waitFor(() => {
			expect(result.current.options).toHaveLength(2);
			expect(result.current.options[0]).toEqual({
				value: 'rcx-first-option-123',
				label: '123',
				avatarUrl: '',
			});
		});
	});

	it('should not add first option when an option already reads as the filter', async () => {
		const mockOptions: PeerAutocompleteOptions[] = [
			{ value: 'user1', label: 'User 1', avatarUrl: '' },
			{ value: 'user2', label: 'user2', avatarUrl: '' },
		];
		mockGetAutocompleteOptions.mockImplementation(async (filter: string) => (filter === 'user2' ? mockOptions : []));

		const { result } = renderHook(() => usePeerAutocomplete(mockOnSelectPeer, undefined), {
			wrapper: appRoot(),
		});

		act(() => {
			result.current.onChangeFilter('user2');
		});

		await waitFor(() => {
			expect(result.current.options).toEqual(mockOptions);
		});
	});

	it('should return value when peerInfo has userId', () => {
		mockGetAutocompleteOptions.mockResolvedValue([]);
		const peerInfo: PeerInfo = { type: 'user', userId: 'user1', displayName: 'User 1' };

		const { result } = renderHook(() => usePeerAutocomplete(mockOnSelectPeer, peerInfo), {
			wrapper: appRoot(),
		});

		expect(result.current.value).toBe('user1');
	});

	it('should return undefined value when peerInfo has no userId', () => {
		mockGetAutocompleteOptions.mockResolvedValue([]);
		const peerInfo: PeerInfo = { type: 'sip', number: '123456' };

		const { result } = renderHook(() => usePeerAutocomplete(mockOnSelectPeer, peerInfo), {
			wrapper: appRoot(),
		});

		expect(result.current.value).toBeUndefined();
	});

	describe('onChangeValue', () => {
		it('should do nothing if value is an array', async () => {
			mockGetAutocompleteOptions.mockResolvedValue([]);

			const { result } = renderHook(() => usePeerAutocomplete(mockOnSelectPeer, undefined), {
				wrapper: appRoot(),
			});

			act(() => {
				result.current.onChangeValue(['value1', 'value2']);
			});

			expect(mockOnSelectPeer).not.toHaveBeenCalled();
		});

		it('should call onSelectPeer with number when value is first option', async () => {
			mockGetAutocompleteOptions.mockResolvedValue([]);

			const { result } = renderHook(() => usePeerAutocomplete(mockOnSelectPeer, undefined), {
				wrapper: appRoot(),
			});

			act(() => {
				result.current.onChangeValue('rcx-first-option-123456');
			});

			expect(mockOnSelectPeer).toHaveBeenCalledWith({ type: 'sip', number: '123456' });
		});

		it('should call onSelectPeer with full peer info when value matches option', async () => {
			const mockOptions: PeerAutocompleteOptions[] = [
				{ value: 'user1', label: 'User 1', avatarUrl: 'avatar.jpg', status: UserStatus.ONLINE },
			];
			mockGetAutocompleteOptions.mockResolvedValue(mockOptions);

			const { result } = renderHook(() => usePeerAutocomplete(mockOnSelectPeer, undefined), {
				wrapper: appRoot(),
			});

			await waitFor(() => {
				expect(result.current.options).toHaveLength(1);
			});

			act(() => {
				result.current.onChangeValue('user1');
			});

			expect(mockOnSelectPeer).toHaveBeenCalledWith({
				type: 'user',
				userId: 'user1',
				displayName: 'User 1',
				avatarUrl: 'avatar.jpg',
				status: UserStatus.ONLINE,
			});
		});

		it('should throw error when value does not match any option', async () => {
			mockGetAutocompleteOptions.mockResolvedValue([]);

			const { result } = renderHook(() => usePeerAutocomplete(mockOnSelectPeer, undefined), {
				wrapper: appRoot(),
			});

			await waitFor(() => {
				expect(result.current.options).toEqual([]);
			});

			expect(() => {
				act(() => {
					result.current.onChangeValue('unknown-user');
				});
			}).toThrow('Peer info not found for value: unknown-user');
		});
	});

	describe('onKeypadPress', () => {
		it('should append key to filter', async () => {
			mockGetAutocompleteOptions.mockResolvedValue([]);

			const { result } = renderHook(() => usePeerAutocomplete(mockOnSelectPeer, undefined), {
				wrapper: appRoot(),
			});

			act(() => {
				result.current.onKeypadPress('1');
			});

			expect(result.current.filter).toBe('1');

			act(() => {
				result.current.onKeypadPress('2');
			});

			expect(result.current.filter).toBe('12');

			act(() => {
				result.current.onKeypadPress('3');
			});

			expect(result.current.filter).toBe('123');
		});
	});

	describe('user presence updates', () => {
		it('should update peer status when user presence changes', async () => {
			const { useUserPresence } = await import('@rocket.chat/ui-contexts');
			const mockUseUserPresence = useUserPresence as jest.MockedFunction<typeof useUserPresence>;

			mockGetAutocompleteOptions.mockResolvedValue([]);
			const peerInfo: PeerInfo = { type: 'user', userId: 'user1', displayName: 'User 1', status: UserStatus.ONLINE };

			mockUseUserPresence.mockReturnValue({ _id: 'user1', status: UserStatus.AWAY, statusText: '' });

			renderHook(() => usePeerAutocomplete(mockOnSelectPeer, peerInfo), {
				wrapper: appRoot(),
			});

			await waitFor(() => {
				expect(mockOnSelectPeer).toHaveBeenCalledWith({
					...peerInfo,
					status: 'away',
				});
			});
		});

		it('should not update peer status when status has not changed', async () => {
			const { useUserPresence } = await import('@rocket.chat/ui-contexts');
			const mockUseUserPresence = useUserPresence as jest.MockedFunction<typeof useUserPresence>;

			mockGetAutocompleteOptions.mockResolvedValue([]);
			const peerInfo: PeerInfo = { type: 'user', userId: 'user1', displayName: 'User 1', status: UserStatus.ONLINE };

			mockUseUserPresence.mockReturnValue({ _id: 'user1', status: UserStatus.ONLINE, statusText: '' });

			renderHook(() => usePeerAutocomplete(mockOnSelectPeer, peerInfo), {
				wrapper: appRoot(),
			});

			await waitFor(() => {
				expect(mockOnSelectPeer).not.toHaveBeenCalled();
			});
		});

		it('should not update when peerInfo is undefined', async () => {
			const { useUserPresence } = await import('@rocket.chat/ui-contexts');
			const mockUseUserPresence = useUserPresence as jest.MockedFunction<typeof useUserPresence>;

			mockGetAutocompleteOptions.mockResolvedValue([]);
			mockUseUserPresence.mockReturnValue({ _id: 'user1', status: UserStatus.ONLINE, statusText: '' });

			renderHook(() => usePeerAutocomplete(mockOnSelectPeer, undefined), {
				wrapper: appRoot(),
			});

			await waitFor(() => {
				expect(mockOnSelectPeer).not.toHaveBeenCalled();
			});
		});

		it('should not update when peerInfo has no status property', async () => {
			const { useUserPresence } = await import('@rocket.chat/ui-contexts');
			const mockUseUserPresence = useUserPresence as jest.MockedFunction<typeof useUserPresence>;

			mockGetAutocompleteOptions.mockResolvedValue([]);
			const peerInfo: PeerInfo = { type: 'sip', number: '123456' };

			mockUseUserPresence.mockReturnValue({ _id: 'user1', status: UserStatus.ONLINE, statusText: '' });

			renderHook(() => usePeerAutocomplete(mockOnSelectPeer, peerInfo), {
				wrapper: appRoot(),
			});

			await waitFor(() => {
				expect(mockOnSelectPeer).not.toHaveBeenCalled();
			});
		});

		it('should not update when useUserPresence returns no status', async () => {
			const { useUserPresence } = await import('@rocket.chat/ui-contexts');
			const mockUseUserPresence = useUserPresence as jest.MockedFunction<typeof useUserPresence>;

			mockGetAutocompleteOptions.mockResolvedValue([]);
			const peerInfo: PeerInfo = { type: 'user', userId: 'user1', displayName: 'User 1', status: UserStatus.ONLINE };

			mockUseUserPresence.mockReturnValue(undefined);

			renderHook(() => usePeerAutocomplete(mockOnSelectPeer, peerInfo), {
				wrapper: appRoot(),
			});

			await waitFor(() => {
				expect(mockOnSelectPeer).not.toHaveBeenCalled();
			});
		});
	});

	describe('cross-call cache isolation', () => {
		it('does not serve cached options from a previous call when the call context changes', async () => {
			const sharedQueryClient = new QueryClient({
				defaultOptions: { queries: { retry: false, gcTime: Infinity } },
			});

			const instance1 = {
				getState: () => ({
					confirmed: true as const,
					callId: 'call-1',
					remoteParticipant: { contact: { type: 'user', id: 'userA-id', username: 'userA', sipExtension: '100' } },
				}),
				on: () => () => undefined,
			} as unknown as MediaSignalingSession;

			const instance2 = {
				getState: () => ({
					confirmed: true as const,
					callId: 'call-2',
					remoteParticipant: { contact: { type: 'user', id: 'userC-id', username: 'userC', sipExtension: '102' } },
				}),
				on: () => () => undefined,
			} as unknown as MediaSignalingSession;

			const call1Options: PeerAutocompleteOptions[] = [
				{ value: 'userA-id', label: 'User A', avatarUrl: '' },
				{ value: 'userB-id', label: 'User B', avatarUrl: '' },
				{ value: 'userC-id', label: 'User C', avatarUrl: '' },
			];
			const call2Options: PeerAutocompleteOptions[] = [
				{ value: 'userA-id', label: 'User A', avatarUrl: '' },
				{ value: 'userB-id', label: 'User B', avatarUrl: '' },
			];

			const buildWrapper = (instance: MediaSignalingSession, getOptions: (filter: string) => Promise<PeerAutocompleteOptions[]>) =>
				mockAppRoot()
					.withQueryClient(sharedQueryClient)
					.wrap((children) => (
						<MockedInstanceProvider instance={instance} getAutocompleteOptions={getOptions}>
							{children}
						</MockedInstanceProvider>
					))
					.build();

			// --- Call context 1: fetch and cache options including user C ---
			mockGetAutocompleteOptions.mockResolvedValue(call1Options);

			const { result: result1, unmount } = renderHook(() => usePeerAutocomplete(mockOnSelectPeer, undefined), {
				wrapper: buildWrapper(instance1, mockGetAutocompleteOptions),
			});

			await waitFor(() => {
				expect(result1.current.options).toEqual(call1Options);
			});

			// The shared QueryClient now holds call1Options under the call-1 context key.
			unmount();

			// --- Call context 2: different call, peer is user C ---
			// Hold the refetch pending so we can assert the synchronous initial state.
			let resolveCall2Fetch!: (value: PeerAutocompleteOptions[]) => void;
			mockGetAutocompleteOptions.mockReturnValueOnce(
				new Promise<PeerAutocompleteOptions[]>((resolve) => {
					resolveCall2Fetch = resolve;
				}),
			);

			const { result: result2 } = renderHook(() => usePeerAutocomplete(mockOnSelectPeer, undefined), {
				wrapper: buildWrapper(instance2, mockGetAutocompleteOptions),
			});

			// CRITICAL: options must NOT be the stale call1Options (which included userC-id, the
			// current call's peer). With the fix, the query key includes the call context, so this
			// is a cache miss and initialData: [] is served — no self-transfer is possible.
			expect(result2.current.options).toEqual([]);

			// Resolve the background fetch and confirm the correct option set arrives.
			await act(async () => {
				resolveCall2Fetch(call2Options);
			});

			await waitFor(() => {
				expect(result2.current.options).toEqual(call2Options);
			});

			sharedQueryClient.clear();
		});

		it('serves cached options when remounting with the same call context', async () => {
			const sharedQueryClient = new QueryClient({
				defaultOptions: { queries: { retry: false, gcTime: Infinity } },
			});

			const instance1 = {
				getState: () => ({
					confirmed: true as const,
					callId: 'call-1',
					remoteParticipant: { contact: { type: 'user', id: 'userA-id', username: 'userA', sipExtension: '100' } },
				}),
				on: () => () => undefined,
			} as unknown as MediaSignalingSession;

			const call1Options: PeerAutocompleteOptions[] = [
				{ value: 'userA-id', label: 'User A', avatarUrl: '' },
				{ value: 'userB-id', label: 'User B', avatarUrl: '' },
			];

			const buildWrapper = (instance: MediaSignalingSession, getOptions: (filter: string) => Promise<PeerAutocompleteOptions[]>) =>
				mockAppRoot()
					.withQueryClient(sharedQueryClient)
					.wrap((children) => (
						<MockedInstanceProvider instance={instance} getAutocompleteOptions={getOptions}>
							{children}
						</MockedInstanceProvider>
					))
					.build();

			// --- Mount 1: fetch and cache options for call-1 ---
			mockGetAutocompleteOptions.mockResolvedValue(call1Options);

			const { result: result1, unmount } = renderHook(() => usePeerAutocomplete(mockOnSelectPeer, undefined), {
				wrapper: buildWrapper(instance1, mockGetAutocompleteOptions),
			});

			await waitFor(() => {
				expect(result1.current.options).toEqual(call1Options);
			});

			unmount();

			// --- Mount 2: same call context → cached data should be served immediately ---
			const { result: result2 } = renderHook(() => usePeerAutocomplete(mockOnSelectPeer, undefined), {
				wrapper: buildWrapper(instance1, mockGetAutocompleteOptions),
			});

			// Same call context → cache hit → stale-but-correct options served synchronously.
			// (A background refetch may fire, but the cached data is correct for this context.)
			expect(result2.current.options).toEqual(call1Options);

			sharedQueryClient.clear();
		});
	});
});
