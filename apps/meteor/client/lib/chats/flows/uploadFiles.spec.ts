import { MAX_MULTIPLE_UPLOADED_FILES } from '../../../../lib/constants';
import { e2e } from '../../e2ee';
import { settings } from '../../settings';
import { dispatchToastMessage } from '../../toast';
import { getImageDimensions } from '../../utils/getImageDimensions';
import type { ChatAPI } from '../ChatAPI';
import { uploadFiles } from './uploadFiles';

jest.mock('../../../../lib/i18n', () => ({ t: (key: string) => key }));
jest.mock('../../e2ee', () => ({ e2e: { getInstanceByRoomId: jest.fn() } }));
jest.mock('../../settings', () => ({ settings: { peek: jest.fn() } }));
jest.mock('../../toast', () => ({ dispatchToastMessage: jest.fn() }));
jest.mock('../../utils/getImageDimensions', () => ({ getImageDimensions: jest.fn() }));

const mockedGetInstanceByRoomId = jest.mocked(e2e.getInstanceByRoomId);
const mockedSettingsPeek = jest.mocked(settings.peek);
const mockedDispatchToastMessage = jest.mocked(dispatchToastMessage);
const mockedGetImageDimensions = jest.mocked(getImageDimensions);

type UploadsStub = {
	get: jest.Mock;
	send: jest.Mock;
};

const encryptedFile = {
	file: new File(['enc'], 'enc.txt', { type: 'text/plain' }),
	key: { kty: 'oct' } as JsonWebKey,
	iv: 'iv',
	type: 'text/plain',
	hash: 'hash',
};

const makeE2eeRoom = (overrides?: Partial<{ isReady: () => boolean; encryptFile: jest.Mock; encryptMessageContent: jest.Mock }>) => ({
	isReady: overrides?.isReady ?? (() => true),
	encryptFile: overrides?.encryptFile ?? jest.fn().mockResolvedValue(encryptedFile),
	encryptMessageContent:
		overrides?.encryptMessageContent ?? jest.fn().mockResolvedValue({ algorithm: 'rc.v2.aes-sha2', iv: 'iv', ciphertext: 'ct' }),
});

const txtFile = (name = 'msg.txt'): File => new File(['hello world'.repeat(1000)], name, { type: 'text/plain' });

const imageFile = (name = 'pic.png'): File => new File([new Uint8Array([1, 2, 3, 4])], name, { type: 'image/png' });

const createChat = (overrides?: { uploads?: Partial<UploadsStub>; room?: { _id: string; encrypted?: boolean } }) => {
	const send = overrides?.uploads?.send ?? jest.fn().mockResolvedValue(undefined);
	const uploads: UploadsStub = {
		get: overrides?.uploads?.get ?? jest.fn().mockReturnValue([]),
		send,
	};
	const focus = jest.fn();
	const chat = {
		composer: { uploads, focus },
		data: {
			getRoom: jest.fn().mockResolvedValue({ _id: 'rid', encrypted: false, ...overrides?.room }),
		},
		action: { performContinuously: jest.fn() },
	} as unknown as ChatAPI;

	return { chat, send, uploads, focus };
};

const noEncryptionSettings = (key: string): unknown => {
	if (key === 'E2E_Enable_Encrypt_Files') return false;
	if (key === 'E2E_Allow_Unencrypted_Messages') return false;
	return undefined;
};

const unencryptedAllowedButFileEncryptionDisabled = (key: string): unknown => {
	if (key === 'E2E_Enable_Encrypt_Files') return false;
	if (key === 'E2E_Allow_Unencrypted_Messages') return true;
	return undefined;
};

const fileEncryptionEnabled = (key: string): unknown => {
	if (key === 'E2E_Enable_Encrypt_Files') return true;
	if (key === 'E2E_Allow_Unencrypted_Messages') return false;
	return undefined;
};

afterEach(() => {
	jest.clearAllMocks();
});

describe('uploadFiles', () => {
	it('throws when the composer has no uploads store', async () => {
		const chat = { composer: { focus: jest.fn() }, data: {}, action: {} } as unknown as ChatAPI;

		await expect(uploadFiles(chat, { files: [txtFile()] })).rejects.toThrow('No uploads store found in composer');
	});

	it('returns false and toasts when the queued uploads would exceed the limit, without uploading', async () => {
		const { chat, send } = createChat({
			uploads: { get: jest.fn().mockReturnValue(Array(MAX_MULTIPLE_UPLOADED_FILES).fill({ id: 'x' })) },
		});

		await expect(uploadFiles(chat, { files: [txtFile()] })).resolves.toBe(false);

		expect(mockedDispatchToastMessage).toHaveBeenCalledWith(
			expect.objectContaining({ type: 'error', message: 'You_cant_upload_more_than__count__files' }),
		);
		expect(send).not.toHaveBeenCalled();
		expect(chat.data.getRoom).not.toHaveBeenCalled();
	});

	it('returns false and toasts when sending unencrypted files is forbidden in an encrypted room, without uploading', async () => {
		mockedSettingsPeek.mockImplementation(noEncryptionSettings);
		const { chat, send, focus } = createChat({ room: { _id: 'rid', encrypted: true } });

		await expect(uploadFiles(chat, { files: [txtFile()] })).resolves.toBe(false);

		expect(mockedDispatchToastMessage).toHaveBeenCalledWith(
			expect.objectContaining({ type: 'error', message: 'You_cant_send_unencrypted_files_in_an_encrypted_room' }),
		);
		expect(send).not.toHaveBeenCalled();
		expect(focus).not.toHaveBeenCalled();
	});

	it('returns true and uploads the file unencrypted when the room has no e2e instance', async () => {
		mockedGetInstanceByRoomId.mockResolvedValue(null);
		const { chat, send, focus } = createChat();

		await expect(uploadFiles(chat, { files: [txtFile()] })).resolves.toBe(true);

		expect(send).toHaveBeenCalledTimes(1);
		expect(send).toHaveBeenCalledWith(expect.any(File));
		expect(mockedDispatchToastMessage).not.toHaveBeenCalled();
		expect(focus).toHaveBeenCalledTimes(1);
		expect(chat.action.performContinuously).toHaveBeenCalledWith('uploading');
	});

	it('returns true and uploads the file unencrypted when file encryption is disabled but the room allows unencrypted messages', async () => {
		mockedSettingsPeek.mockImplementation(unencryptedAllowedButFileEncryptionDisabled);
		mockedGetInstanceByRoomId.mockResolvedValue(makeE2eeRoom() as never);
		const { chat, send } = createChat({ room: { _id: 'rid', encrypted: true } });

		await expect(uploadFiles(chat, { files: [txtFile()] })).resolves.toBe(true);

		expect(send).toHaveBeenCalledTimes(1);
		expect(send).toHaveBeenCalledWith(expect.any(File));
		expect(mockedDispatchToastMessage).not.toHaveBeenCalled();
	});

	it('returns false and toasts Error_encrypting_file when the e2e room is not ready, without uploading', async () => {
		mockedSettingsPeek.mockImplementation(fileEncryptionEnabled);
		mockedGetInstanceByRoomId.mockResolvedValue(makeE2eeRoom({ isReady: () => false }) as never);
		const { chat, send, focus } = createChat({ room: { _id: 'rid', encrypted: true } });

		await expect(uploadFiles(chat, { files: [txtFile()] })).resolves.toBe(false);

		expect(mockedDispatchToastMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', message: 'Error_encrypting_file' }));
		expect(send).not.toHaveBeenCalled();
		expect(focus).toHaveBeenCalledTimes(1);
	});

	it('returns false and toasts Error_encrypting_file when encrypting the file resolves empty, without uploading', async () => {
		mockedSettingsPeek.mockImplementation(fileEncryptionEnabled);
		mockedGetInstanceByRoomId.mockResolvedValue(makeE2eeRoom({ encryptFile: jest.fn().mockResolvedValue(undefined) }) as never);
		const { chat, send } = createChat({ room: { _id: 'rid', encrypted: true } });

		await expect(uploadFiles(chat, { files: [txtFile()] })).resolves.toBe(false);

		expect(mockedDispatchToastMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', message: 'Error_encrypting_file' }));
		expect(send).not.toHaveBeenCalled();
	});

	it('returns false when encrypting the file rejects, without uploading', async () => {
		mockedSettingsPeek.mockImplementation(fileEncryptionEnabled);
		mockedGetInstanceByRoomId.mockResolvedValue(makeE2eeRoom({ encryptFile: jest.fn().mockRejectedValue(new Error('boom')) }) as never);
		const { chat, send } = createChat({ room: { _id: 'rid', encrypted: true } });

		await expect(uploadFiles(chat, { files: [txtFile()] })).resolves.toBe(false);

		expect(send).not.toHaveBeenCalled();
	});

	it('returns true and sends the encrypted file with its content when e2e is ready and encryption succeeds', async () => {
		mockedSettingsPeek.mockImplementation(fileEncryptionEnabled);
		const room = makeE2eeRoom();
		mockedGetInstanceByRoomId.mockResolvedValue(room as never);
		const { chat, send } = createChat({ room: { _id: 'rid', encrypted: true } });
		const file = txtFile();

		await expect(uploadFiles(chat, { files: [file] })).resolves.toBe(true);

		expect(room.encryptFile).toHaveBeenCalledWith(file);
		expect(room.encryptMessageContent).toHaveBeenCalledTimes(1);
		expect(send).toHaveBeenCalledTimes(1);
		const [, encryptedPayload] = send.mock.calls[0];
		expect(encryptedPayload.rawFile).toBe(file);
		expect(encryptedPayload.encryptedFile).toBe(encryptedFile);
		expect(encryptedPayload.fileContent.raw).toEqual({
			type: 'text/plain',
			typeGroup: 'text',
			name: file.name,
			encryption: { key: encryptedFile.key, iv: encryptedFile.iv },
			hashes: { sha256: encryptedFile.hash },
		});
		expect(encryptedPayload.imageDimensions).toBeUndefined();
		expect(mockedDispatchToastMessage).not.toHaveBeenCalled();
	});

	it('forwards image dimensions for image files when encryption succeeds', async () => {
		mockedSettingsPeek.mockImplementation(fileEncryptionEnabled);
		mockedGetImageDimensions.mockResolvedValue({ height: 10, width: 20 });
		const room = makeE2eeRoom();
		mockedGetInstanceByRoomId.mockResolvedValue(room as never);
		const { chat, send } = createChat({ room: { _id: 'rid', encrypted: true } });
		const file = imageFile();

		await expect(uploadFiles(chat, { files: [file] })).resolves.toBe(true);

		expect(mockedGetImageDimensions).toHaveBeenCalledWith(file);
		expect(send.mock.calls[0][1].imageDimensions).toEqual({ height: 10, width: 20 });
	});

	it('invokes resetFileInput before dispatching the uploads', async () => {
		mockedGetInstanceByRoomId.mockResolvedValue(null);
		const { chat, send } = createChat();
		const resetFileInput = jest.fn();

		await expect(uploadFiles(chat, { files: [txtFile()], resetFileInput })).resolves.toBe(true);

		expect(resetFileInput).toHaveBeenCalledTimes(1);
		expect(resetFileInput.mock.invocationCallOrder[0]).toBeLessThan(send.mock.invocationCallOrder[0]);
	});

	it('returns true when every file in a batch proceeds', async () => {
		mockedGetInstanceByRoomId.mockResolvedValue(null);
		const { chat, send } = createChat();

		await expect(uploadFiles(chat, { files: [txtFile('a.txt'), txtFile('b.txt')] })).resolves.toBe(true);

		expect(send).toHaveBeenCalledTimes(2);
	});

	it('returns false when one file in a batch hits the encryption guard, and still uploads the others', async () => {
		mockedSettingsPeek.mockImplementation(fileEncryptionEnabled);
		const room = makeE2eeRoom({
			encryptFile: jest.fn().mockResolvedValueOnce(encryptedFile).mockResolvedValueOnce(undefined),
		});
		mockedGetInstanceByRoomId.mockResolvedValue(room as never);
		const { chat, send } = createChat({ room: { _id: 'rid', encrypted: true } });

		await expect(uploadFiles(chat, { files: [txtFile('a.txt'), txtFile('b.txt')] })).resolves.toBe(false);

		expect(send).toHaveBeenCalledTimes(1);
		expect(mockedDispatchToastMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', message: 'Error_encrypting_file' }));
	});
});
