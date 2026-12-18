import { mockAppRoot } from '@rocket.chat/mock-providers';
import { ModalContext } from '@rocket.chat/ui-contexts';
import { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';

import { createFakeUser } from '../../../../../../tests/mocks/data';
import type { ReportUserModalProps } from '../../../contextualBar/UserInfo/ReportUserModal';
import { useReportUser } from './useReportUser';

const TARGET_USER_ID = 'target-user-id';

const renderReportUserHook = ({
	dispatch,
	endpoint,
	setModal = jest.fn(),
	user = createFakeUser({ _id: TARGET_USER_ID, username: 'target' }),
}: {
	dispatch: jest.Mock;
	endpoint: jest.Mock;
	setModal?: jest.Mock;
	user?: ReturnType<typeof createFakeUser>;
}) => {
	const { result } = renderHook(() => useReportUser(user), {
		wrapper: mockAppRoot()
			.withJohnDoe()
			.withToastMessageDispatch(dispatch)
			.withEndpoint('POST', '/v1/moderation.reportUser', endpoint)
			.withQueryClient(new QueryClient({ defaultOptions: { mutations: { retry: false } } }))
			.wrap((children) => (
				<ModalContext.Provider value={{ modal: { setModal }, currentModal: { component: null } }}>{children}</ModalContext.Provider>
			))
			.build(),
	});

	return { result, setModal };
};

describe('useReportUser', () => {
	it('returns undefined when the target user is the current user', () => {
		const dispatch = jest.fn();
		const { result } = renderReportUserHook({
			dispatch,
			endpoint: jest.fn(),
			user: createFakeUser({ _id: 'john.doe', username: 'john.doe' }),
		});

		expect(result.current).toBeUndefined();
		expect(dispatch).not.toHaveBeenCalled();
	});

	it('dispatches a success toast and closes the modal when the report succeeds', async () => {
		const dispatch = jest.fn();
		const endpoint = jest.fn(() => ({ success: true }));

		const { result, setModal } = renderReportUserHook({ dispatch, endpoint });

		expect(result.current).toBeDefined();

		act(() => result.current?.onClick?.());
		const modal: ReactElement<ReportUserModalProps> = setModal.mock.calls[0][0];
		await act(async () => {
			modal.props.onConfirm('spam');
		});

		expect(endpoint).toHaveBeenCalledWith({ description: 'spam', userId: TARGET_USER_ID });
		await waitFor(() =>
			expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'success', message: 'Report_has_been_sent' })),
		);
		expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'error' }));
		expect(setModal).toHaveBeenLastCalledWith();
	});

	it('dispatches an error toast and closes the modal when the report fails', async () => {
		const dispatch = jest.fn();
		const endpoint = jest.fn(() => Promise.reject(new Error('moderation.reportUser failed')));

		const { result, setModal } = renderReportUserHook({ dispatch, endpoint });

		act(() => result.current?.onClick?.());
		const modal: ReactElement<ReportUserModalProps> = setModal.mock.calls[0][0];
		await act(async () => {
			modal.props.onConfirm('spam');
		});

		expect(endpoint).toHaveBeenCalledWith({ description: 'spam', userId: TARGET_USER_ID });
		await waitFor(() => expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', message: expect.any(Error) })));
		expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'success' }));
		expect(setModal).toHaveBeenLastCalledWith();
	});
});
