import type { IUser } from '@rocket.chat/core-typings';
import { GenericModal, imperativeModal } from '@rocket.chat/ui-client';

import { settings } from '../../settings';
import { dispatchToastMessage } from '../../toast';
import { getUser } from '../../user';
import type { ChatAPI } from '../ChatAPI';
import { processTooLongMessage } from './processTooLongMessage';

jest.mock('@rocket.chat/ui-client', () => ({
	GenericModal: 'GenericModal',
	imperativeModal: { open: jest.fn(), close: jest.fn() },
}));
jest.mock('../../../../lib/i18n', () => ({ t: (key: string) => key }));
jest.mock('../../settings', () => ({ settings: { peek: jest.fn() } }));
jest.mock('../../toast', () => ({ dispatchToastMessage: jest.fn() }));
jest.mock('../../user', () => ({ getUser: jest.fn() }));

type GenericModalCall = {
	component: unknown;
	props: {
		title: unknown;
		children: unknown;
		variant: string;
		onConfirm: () => Promise<void>;
		onClose: () => void;
		onCancel: () => void;
	};
};

const mockedSettingsPeek = jest.mocked(settings.peek);
const mockedDispatchToastMessage = jest.mocked(dispatchToastMessage);
const mockedGetUser = jest.mocked(getUser);

const longMsg = 'a'.repeat(20);

const createChat = () => {
	const clear = jest.fn();
	const setText = jest.fn();
	const uploadFiles = jest.fn();
	const chat = {
		composer: { clear, setText },
		currentEditingMessage: { getMID: () => undefined },
		flows: { uploadFiles },
	} as unknown as ChatAPI;

	return { chat, clear, setText, uploadFiles };
};

const modalProps = () => jest.mocked(imperativeModal.open).mock.calls.at(-1)?.[0] as GenericModalCall | undefined;

const openedModalProps = (): GenericModalCall => {
	const call = modalProps();
	expect(call).toBeDefined();
	return call as GenericModalCall;
};

const enableConversion = (): void => {
	mockedSettingsPeek.mockImplementation((key) => {
		if (key === 'Message_MaxAllowedSize') return 10;
		if (key === 'FileUpload_Enabled') return true;
		if (key === 'Message_AllowConvertLongMessagesToAttachment') return true;
		return undefined;
	});
};

beforeEach(() => {
	mockedGetUser.mockReturnValue({ _id: 'u1', username: 'john.doe', name: 'John Doe' } as IUser);
	enableConversion();
});

afterEach(() => {
	jest.clearAllMocks();
});

describe('processTooLongMessage', () => {
	it('returns false without opening a modal when the message fits within the allowed size', async () => {
		mockedSettingsPeek.mockImplementation((key) => {
			if (key === 'Message_MaxAllowedSize') return 1000;
			return undefined;
		});
		const { chat, clear, setText, uploadFiles } = createChat();

		await expect(processTooLongMessage(chat, { msg: 'short' })).resolves.toBe(false);

		expect(imperativeModal.open).not.toHaveBeenCalled();
		expect(clear).not.toHaveBeenCalled();
		expect(setText).not.toHaveBeenCalled();
		expect(uploadFiles).not.toHaveBeenCalled();
	});

	it('shows a Message_too_long toast and restores the text when conversion is disabled, without opening a modal', async () => {
		mockedSettingsPeek.mockImplementation((key) => {
			if (key === 'Message_MaxAllowedSize') return 10;
			if (key === 'FileUpload_Enabled') return true;
			if (key === 'Message_AllowConvertLongMessagesToAttachment') return false;
			return undefined;
		});
		const { chat, clear, setText, uploadFiles } = createChat();

		await expect(processTooLongMessage(chat, { msg: longMsg })).resolves.toBe(true);

		expect(mockedDispatchToastMessage).toHaveBeenCalledWith({ type: 'error', message: expect.any(Error) });
		expect(setText).toHaveBeenCalledWith(longMsg);
		expect(imperativeModal.open).not.toHaveBeenCalled();
		expect(clear).not.toHaveBeenCalled();
		expect(uploadFiles).not.toHaveBeenCalled();
	});

	it('shows a Message_too_long toast and restores the text when file uploads are disabled', async () => {
		mockedSettingsPeek.mockImplementation((key) => {
			if (key === 'Message_MaxAllowedSize') return 10;
			if (key === 'FileUpload_Enabled') return false;
			if (key === 'Message_AllowConvertLongMessagesToAttachment') return true;
			return undefined;
		});
		const { chat, clear, setText, uploadFiles } = createChat();

		await expect(processTooLongMessage(chat, { msg: longMsg })).resolves.toBe(true);

		expect(mockedDispatchToastMessage).toHaveBeenCalledWith({ type: 'error', message: expect.any(Error) });
		expect(setText).toHaveBeenCalledWith(longMsg);
		expect(imperativeModal.open).not.toHaveBeenCalled();
		expect(clear).not.toHaveBeenCalled();
		expect(uploadFiles).not.toHaveBeenCalled();
	});

	it('shows a Message_too_long toast and restores the text while editing a message, even when conversion is enabled', async () => {
		const clear = jest.fn();
		const setText = jest.fn();
		const uploadFiles = jest.fn();
		const chat = {
			composer: { clear, setText },
			currentEditingMessage: { getMID: () => 'mid-1' },
			flows: { uploadFiles },
		} as unknown as ChatAPI;

		await expect(processTooLongMessage(chat, { msg: longMsg })).resolves.toBe(true);

		expect(mockedDispatchToastMessage).toHaveBeenCalledWith({ type: 'error', message: expect.any(Error) });
		expect(setText).toHaveBeenCalledWith(longMsg);
		expect(imperativeModal.open).not.toHaveBeenCalled();
		expect(clear).not.toHaveBeenCalled();
		expect(uploadFiles).not.toHaveBeenCalled();
	});

	it('opens a warning modal offering to send the long message as an attachment', async () => {
		const { chat, clear, setText, uploadFiles } = createChat();

		void processTooLongMessage(chat, { msg: longMsg });

		expect(imperativeModal.open).toHaveBeenCalledTimes(1);
		const modal = openedModalProps();
		expect(modal.component).toBe(GenericModal);
		expect(modal.props).toEqual(
			expect.objectContaining({
				title: 'Message_too_long',
				children: 'Send_it_as_attachment_instead_question',
				variant: 'warning',
			}),
		);
		expect(typeof modal.props.onConfirm).toBe('function');
		expect(typeof modal.props.onClose).toBe('function');
		expect(clear).not.toHaveBeenCalled();
		expect(setText).not.toHaveBeenCalled();
		expect(uploadFiles).not.toHaveBeenCalled();
	});

	describe('onConfirm', () => {
		it('converts the message into a .txt file, uploads it, and clears the composer only after the upload proceeds', async () => {
			const { chat, clear, setText, uploadFiles } = createChat();
			uploadFiles.mockResolvedValue(true);

			const pending = processTooLongMessage(chat, { msg: longMsg });
			const { onConfirm } = openedModalProps().props;

			await onConfirm();
			await expect(pending).resolves.toBe(true);

			expect(imperativeModal.close).toHaveBeenCalledTimes(1);
			expect(uploadFiles).toHaveBeenCalledTimes(1);
			expect(uploadFiles).toHaveBeenCalledWith({ files: [expect.any(File)] });

			const file = uploadFiles.mock.calls[0][0].files[0] as File;
			expect(file.type).toBe('text/plain');
			expect(file.name).toMatch(/^john\.doe - .*\.txt$/);
			expect(file.size).toBe(longMsg.length);

			expect(clear).toHaveBeenCalledTimes(1);
			expect(setText).not.toHaveBeenCalled();

			const [closeOrder] = jest.mocked(imperativeModal.close).mock.invocationCallOrder;
			const [uploadOrder] = uploadFiles.mock.invocationCallOrder;
			const [clearOrder] = clear.mock.invocationCallOrder;
			expect(closeOrder).toBeLessThan(uploadOrder);
			expect(uploadOrder).toBeLessThan(clearOrder);
		});

		it('does not clear the composer before uploadFiles is awaited', async () => {
			const { chat, clear } = createChat();
			let seenClearAtCallTime = false;
			jest.mocked(chat.flows.uploadFiles).mockImplementation(() => {
				seenClearAtCallTime = clear.mock.calls.length > 0;
				return Promise.resolve(true);
			});

			void processTooLongMessage(chat, { msg: longMsg });
			const { onConfirm } = openedModalProps().props;
			await onConfirm();

			expect(seenClearAtCallTime).toBe(false);
		});

		it('restores the composer text when the upload does not proceed, without clearing', async () => {
			const { chat, clear, setText, uploadFiles } = createChat();
			uploadFiles.mockResolvedValue(false);

			const pending = processTooLongMessage(chat, { msg: longMsg });
			const { onConfirm } = openedModalProps().props;

			await onConfirm();
			await expect(pending).resolves.toBe(true);

			expect(imperativeModal.close).toHaveBeenCalledTimes(1);
			expect(uploadFiles).toHaveBeenCalledTimes(1);
			expect(setText).toHaveBeenCalledWith(longMsg);
			expect(clear).not.toHaveBeenCalled();
		});

		it('restores the composer text when the upload throws, without clearing, instead of leaving it empty or hanging', async () => {
			const { chat, clear, setText, uploadFiles } = createChat();
			uploadFiles.mockRejectedValue(new Error('upload failed'));

			const pending = processTooLongMessage(chat, { msg: longMsg });
			const { onConfirm } = openedModalProps().props;

			await expect(onConfirm()).resolves.toBeUndefined();
			await expect(pending).resolves.toBe(true);

			expect(uploadFiles).toHaveBeenCalledTimes(1);
			expect(clear).not.toHaveBeenCalled();
			expect(setText).toHaveBeenCalledWith(longMsg);
		});
	});

	describe('onClose / onCancel', () => {
		it('dismisses the modal without clearing the composer or uploading when the user closes the modal', async () => {
			const { chat, clear, setText, uploadFiles } = createChat();

			const pending = processTooLongMessage(chat, { msg: longMsg });
			const { onClose, onCancel } = openedModalProps().props;

			onClose?.();
			await expect(pending).resolves.toBe(true);

			expect(imperativeModal.close).toHaveBeenCalledTimes(1);
			expect(uploadFiles).not.toHaveBeenCalled();
			expect(clear).not.toHaveBeenCalled();
			expect(setText).not.toHaveBeenCalled();

			onCancel?.();
			expect(imperativeModal.close).toHaveBeenCalledTimes(2);
		});
	});
});
