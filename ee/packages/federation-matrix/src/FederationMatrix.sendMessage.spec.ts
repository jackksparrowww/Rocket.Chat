import { LocalBroker, ServiceClass, api } from '@rocket.chat/core-services';
import type { ISettingsService } from '@rocket.chat/core-services';
import type { IMessage, IRoomNativeFederated, IUser, MessageAttachment, SettingValue } from '@rocket.chat/core-typings';
import { federationSDK } from '@rocket.chat/federation-sdk';
import { mockModel } from '@rocket.chat/models/testing';

import { FederationMatrix } from './FederationMatrix';

jest.mock('@rocket.chat/federation-sdk', () => ({
	federationSDK: { sendMessage: jest.fn() },
	// passthrough schemas so handleQuoteMessage/handleThreadedMessage can call .parse on the ids under test
	eventIdSchema: { parse: (v: string) => v },
	roomIdSchema: { parse: (v: string) => v },
	userIdSchema: { parse: (v: string) => v },
	FederationRequestError: class FederationRequestError extends Error {},
}));

jest.mock('@rocket.chat/logger', () => ({
	Logger: jest.fn().mockImplementation(() => ({
		debug: jest.fn(),
		info: jest.fn(),
		warn: jest.fn(),
		error: jest.fn(),
		success: jest.fn(),
	})),
}));

class SettingsService extends ServiceClass implements Pick<ISettingsService, 'get'> {
	protected name = 'settings';

	async get<T extends SettingValue>(settingId: string): Promise<T> {
		return (settingId === 'Federation_Service_Domain' ? 'local.test' : undefined) as T;
	}
}

const room = {
	_id: 'room1',
	t: 'p',
	federated: true,
	federation: { mrid: '!room1:remote.test', origin: 'remote.test' },
} as IRoomNativeFederated;
const user = { _id: 'user1', username: 'alice' } as IUser;

const settings = new SettingsService();
const federation = new FederationMatrix();

const sendMessage = jest.mocked(federationSDK.sendMessage);

const messagesFindOneById = jest.fn();
const messagesFindLatestFederationThreadMessageByTmid = jest.fn();
const messagesSetFederationEventIdById = jest.fn();

const quoteAttachment = (messageId: string): MessageAttachment =>
	({
		message_link: `http://local.test/group/room1/msg=${messageId}`,
		author_name: 'bob',
		author_icon: '',
		text: 'original',
	}) as MessageAttachment;

const loggerWarn = jest.mocked((federation as unknown as { logger: { warn: jest.Mock } }).logger.warn);

describe('FederationMatrix.sendMessage quote handling', () => {
	beforeAll(async () => {
		api.setBroker(new LocalBroker());
		api.registerService(settings);
		await federation.started();

		mockModel('Messages', {
			findOneById: messagesFindOneById,
			findLatestFederationThreadMessageByTmid: messagesFindLatestFederationThreadMessageByTmid,
			setFederationEventIdById: messagesSetFederationEventIdById,
		});
	});

	afterAll(async () => {
		await api.destroyService(settings);
	});

	beforeEach(() => {
		messagesFindOneById.mockReset();
		messagesFindLatestFederationThreadMessageByTmid.mockReset();
		messagesSetFederationEventIdById.mockReset();
		sendMessage.mockReset().mockResolvedValue({ eventId: '$newEvent' } as never);
		loggerWarn.mockReset();
	});

	it('sends the message as a plain non-reply when the quoted target has no federation event id (no longer throws)', async () => {
		const message = {
			_id: 'msg1',
			rid: 'room1',
			msg: 'hello',
			u: { _id: 'user1', username: 'alice' },
			attachments: [quoteAttachment('quoteTarget')],
		} as IMessage;

		// quoted target exists but has no federation.eventId (e.g. prior failed Matrix send, system message, cross-room quote)
		messagesFindOneById.mockResolvedValue({ _id: 'quoteTarget' });

		await federation.sendMessage(message, room, user);

		expect(sendMessage).toHaveBeenCalledTimes(1);
		expect(sendMessage).toHaveBeenCalledWith('!room1:remote.test', 'hello', expect.any(String), '@alice:local.test', undefined);
		expect(messagesSetFederationEventIdById).toHaveBeenCalledWith('msg1', '$newEvent');
		expect(loggerWarn).toHaveBeenCalled();
	});

	it('sends the message with a reply relation when the quoted target has a federation event id', async () => {
		const message = {
			_id: 'msg2',
			rid: 'room1',
			msg: 'hello',
			u: { _id: 'user1', username: 'alice' },
			attachments: [quoteAttachment('quoteTarget')],
		} as IMessage;

		messagesFindOneById.mockResolvedValue({ _id: 'quoteTarget', federation: { eventId: '$quoteEvent' } });

		await federation.sendMessage(message, room, user);

		expect(sendMessage).toHaveBeenCalledTimes(1);
		expect(sendMessage).toHaveBeenCalledWith('!room1:remote.test', 'hello', expect.any(String), '@alice:local.test', {
			replyToEventId: '$quoteEvent',
		});
		expect(messagesSetFederationEventIdById).toHaveBeenCalledWith('msg2', '$newEvent');
		expect(loggerWarn).not.toHaveBeenCalled();
	});

	it('falls back to the latest federated thread message when a threaded quote target is unresolvable', async () => {
		const message = {
			_id: 'tmsg1',
			rid: 'room1',
			msg: 'reply in thread',
			tmid: 'threadRoot',
			u: { _id: 'user1', username: 'alice' },
			attachments: [quoteAttachment('quoteTarget')],
		} as IMessage;

		// thread root has an event id (required by handleThreadedMessage); quote target does not
		messagesFindOneById.mockImplementation(async (id: string) => {
			if (id === 'threadRoot') {
				return { _id: 'threadRoot', federation: { eventId: '$rootEvent' } };
			}
			return { _id: 'quoteTarget' };
		});
		messagesFindLatestFederationThreadMessageByTmid.mockResolvedValue({ federation: { eventId: '$latestEvent' } });

		await federation.sendMessage(message, room, user);

		expect(sendMessage).toHaveBeenCalledTimes(1);
		expect(sendMessage).toHaveBeenCalledWith('!room1:remote.test', 'reply in thread', expect.any(String), '@alice:local.test', {
			threadEventId: '$rootEvent',
			latestThreadEventId: '$latestEvent',
		});
		expect(messagesFindLatestFederationThreadMessageByTmid).toHaveBeenCalledWith('threadRoot', 'tmsg1');
		expect(messagesSetFederationEventIdById).toHaveBeenCalledWith('tmsg1', '$newEvent');
		expect(loggerWarn).toHaveBeenCalled();
	});
});
