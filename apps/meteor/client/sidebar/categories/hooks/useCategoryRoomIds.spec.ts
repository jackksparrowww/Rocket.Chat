import { useUserSubscriptions } from '@rocket.chat/ui-contexts';
import { renderHook } from '@testing-library/react';

import { useCategoryRoomIds } from './useCategoryRoomIds';

jest.mock('@rocket.chat/ui-contexts', () => ({
	useUserSubscriptions: jest.fn(),
}));

const mockedUseUserSubscriptions = jest.mocked(useUserSubscriptions);

const inCategory = (overrides: { rid: string; open?: boolean }) => ({ rid: overrides.rid, open: overrides.open ?? true }) as any;

afterEach(() => {
	mockedUseUserSubscriptions.mockReset();
});

it('queries subscriptions by the given category id and no `open` filter', () => {
	mockedUseUserSubscriptions.mockReturnValue([]);

	renderHook(() => useCategoryRoomIds('cat-a'));

	expect(mockedUseUserSubscriptions).toHaveBeenCalledTimes(1);
	expect(mockedUseUserSubscriptions).toHaveBeenCalledWith({ category: 'cat-a' });
});

it('does not exclude closed rooms (open: false) from the query', () => {
	mockedUseUserSubscriptions.mockReturnValue([]);

	renderHook(() => useCategoryRoomIds('cat-a'));

	const query = mockedUseUserSubscriptions.mock.calls[0][0];
	expect(query).not.toHaveProperty('open');
});

it('returns the rids of both open and closed subscriptions assigned to the category', () => {
	mockedUseUserSubscriptions.mockReturnValue([
		inCategory({ rid: 'room-1', open: true }),
		inCategory({ rid: 'room-2', open: false }),
		inCategory({ rid: 'room-3' }),
	]);

	const { result } = renderHook(() => useCategoryRoomIds('cat-a'));

	expect(result.current).toEqual(['room-1', 'room-2', 'room-3']);
});

it('returns an empty list when the category has no rooms', () => {
	mockedUseUserSubscriptions.mockReturnValue([]);

	const { result } = renderHook(() => useCategoryRoomIds('cat-a'));

	expect(result.current).toEqual([]);
});

it('updates the query when the category id changes', () => {
	mockedUseUserSubscriptions.mockReturnValue([]);

	const { rerender } = renderHook(({ id }: { id: string }) => useCategoryRoomIds(id), { initialProps: { id: 'cat-a' } });

	expect(mockedUseUserSubscriptions).toHaveBeenLastCalledWith({ category: 'cat-a' });

	rerender({ id: 'cat-b' });

	expect(mockedUseUserSubscriptions).toHaveBeenLastCalledWith({ category: 'cat-b' });
});
