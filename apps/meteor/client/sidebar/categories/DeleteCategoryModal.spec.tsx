import { mockAppRoot } from '@rocket.chat/mock-providers';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import userEvent from '@testing-library/user-event';

import DeleteCategoryModal from './DeleteCategoryModal';
import { useCategoryRoomIds } from './hooks/useCategoryRoomIds';
import { useDeleteCategory } from './hooks/useDeleteCategory';

jest.mock('./hooks/useCategoryRoomIds', () => ({
	useCategoryRoomIds: jest.fn(),
}));
jest.mock('./hooks/useDeleteCategory', () => ({
	useDeleteCategory: jest.fn(),
}));

const mockedUseCategoryRoomIds = jest.mocked(useCategoryRoomIds);
const mockedUseDeleteCategory = jest.mocked(useDeleteCategory);

const wrapper = mockAppRoot()
	.withTranslations('en', 'core', {
		Delete_category: 'Delete category',
		Delete: 'Delete',
		Cancel: 'Cancel',
		Anything_you_added_to__name__will_move_back_to_default: 'Anything you added to {{name}} will move back to default',
		No_content_access_or_security_setting_will_be_lost_or_changed: 'No content will be lost',
		Category__name__deleted: 'Category {{name}} deleted',
	})
	.build();

const mutateAsync = jest.fn().mockResolvedValue(undefined);

beforeEach(() => {
	mutateAsync.mockClear();
	mockedUseDeleteCategory.mockReturnValue({ mutateAsync, isPending: false } as any);
});

it('passes every room id returned by useCategoryRoomIds (including closed rooms) to the delete cleanup', async () => {
	// Simulate the post-fix hook output: a closed room's rid is present alongside an open room's.
	mockedUseCategoryRoomIds.mockReturnValue(['open-room', 'closed-room']);

	render(<DeleteCategoryModal category={{ _id: 'cat-a', name: 'Work' } as any} onClose={jest.fn()} />, { wrapper });

	await userEvent.click(screen.getByRole('button', { name: 'Delete' }));

	expect(mutateAsync).toHaveBeenCalledTimes(1);
	expect(mutateAsync).toHaveBeenCalledWith({ categoryId: 'cat-a', roomIds: ['open-room', 'closed-room'] });
});

it('still sends the cleanup request when the category only contains closed rooms', async () => {
	mockedUseCategoryRoomIds.mockReturnValue(['closed-room']);

	render(<DeleteCategoryModal category={{ _id: 'cat-a', name: 'Work' } as any} onClose={jest.fn()} />, { wrapper });

	await userEvent.click(screen.getByRole('button', { name: 'Delete' }));

	expect(mutateAsync).toHaveBeenCalledWith({ categoryId: 'cat-a', roomIds: ['closed-room'] });
});
