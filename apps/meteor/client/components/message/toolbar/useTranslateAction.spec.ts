import type { IMessage, IRoom, ISubscription, IThreadMainMessage, IThreadMessage } from '@rocket.chat/core-typings';
import { mockAppRoot } from '@rocket.chat/mock-providers';
import { QueryClient } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';

import { createFakeMessage, createFakeRoom, createFakeSubscription, createFakeUser } from '../../../../tests/mocks/data';
import { AutoTranslate } from '../../../lib/autotranslate';
import { roomsQueryKeys } from '../../../lib/queryKeys';
import type { ThreadMessagesInfiniteData } from '../../../lib/utils/threadMessageUtils';
import { Messages } from '../../../stores';
import { useTranslateAction } from './useTranslateAction';
import { useViewOriginalTranslationAction } from './useViewOriginalTranslationAction';

jest.mock('../../../lib/rooms/roomCoordinator', () => ({
	roomCoordinator: { isLivechatRoom: (type: string) => type === 'l' },
}));

const user = createFakeUser({ _id: 'current-user-id' });
const room = createFakeRoom({ t: 'c' });
const subscription = createFakeSubscription({ autoTranslate: true, autoTranslateLanguage: 'pt' });
const translateMessage = jest.fn();

type TestMessage = IMessage & { autoTranslateShowInverse?: boolean; autoTranslateFetching?: boolean };

const messageFrom = (overrides: Partial<TestMessage> = {}) =>
	createFakeMessage({ _id: 'message-id', u: { _id: 'other-user-id', username: 'other' }, ...overrides }) as TestMessage;

const translated = (language: string) =>
	({ translations: { [language]: 'texto' }, translationProvider: 'provider' }) as Partial<TestMessage>;

const wrapperWith = ({
	setting = true,
	permission = true,
	loggedIn = true,
	queryClient,
}: { setting?: boolean; permission?: boolean; loggedIn?: boolean; queryClient?: QueryClient } = {}) => {
	const root = mockAppRoot()
		.withSetting('AutoTranslate_Enabled', setting)
		.withEndpoint('POST', '/v1/autotranslate.translateMessage', translateMessage);
	if (permission) {
		root.withPermission('auto-translate');
	}
	if (loggedIn) {
		root.withUser(user);
	}
	if (queryClient) {
		root.withQueryClient(queryClient);
	}
	return root.build();
};

const renderTranslate = (message: TestMessage, options: { room?: IRoom; subscription?: ISubscription } = {}, wrapper = wrapperWith()) =>
	renderHook(() => useTranslateAction(message, { room, subscription, ...options }), { wrapper }).result.current;

const renderViewOriginal = (message: TestMessage, options: { room?: IRoom; subscription?: ISubscription } = {}, wrapper = wrapperWith()) =>
	renderHook(() => useViewOriginalTranslationAction(message, { room, subscription, ...options }), { wrapper }).result.current;

const seedThreadReplyCache = (queryClient: QueryClient, message: TestMessage): void => {
	queryClient.setQueryData<ThreadMessagesInfiniteData>(threadMessagesKey(), {
		pages: [{ items: [message as IThreadMessage], itemCount: 1 }],
		pageParams: [0],
	});
};

const seedThreadMainMessageCache = (queryClient: QueryClient, message: TestMessage): void => {
	queryClient.setQueryData<IThreadMainMessage>(roomsQueryKeys.threadMainMessage(room._id, message._id), message as IThreadMainMessage);
};

const THREAD_MAIN_ID = 'thread-main-id';
const threadMessagesKey = () => roomsQueryKeys.threadMessages(room._id, THREAD_MAIN_ID);

const replyInCache = (overrides: Partial<TestMessage> = {}): TestMessage =>
	messageFrom({ tmid: THREAD_MAIN_ID, rid: room._id, ...overrides });

describe('message translation actions', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		Messages.state.replaceAll([]);
		AutoTranslate.messageIdsToWait = {};
	});

	describe('useTranslateAction', () => {
		it('should offer the action on a message of another user when auto-translate is on for the room', () => {
			expect(renderTranslate(messageFrom())).toMatchObject({ id: 'translate' });
		});

		it.each([
			['the setting is off', { setting: false }],
			['the user lacks the permission', { permission: false }],
			['no user is logged in', { loggedIn: false }],
		])('should not offer the action when %s', (_case, options) => {
			expect(renderTranslate(messageFrom(), {}, wrapperWith(options))).toBeNull();
		});

		it('should not offer the action on a message of the user', () => {
			expect(renderTranslate(messageFrom({ u: { _id: user._id, username: 'me' } }))).toBeNull();
		});

		it('should not offer the action when auto-translate is off for the room', () => {
			expect(renderTranslate(messageFrom(), { subscription: createFakeSubscription({ autoTranslate: false }) })).toBeNull();
		});

		it('should offer the action in a livechat room with no auto-translate on the subscription', () => {
			expect(
				renderTranslate(messageFrom(), {
					room: createFakeRoom({ t: 'l' }),
					subscription: createFakeSubscription({ autoTranslate: false }),
				}),
			).not.toBeNull();
		});

		it('should not offer the action when the message is already translated to the language of the user', () => {
			expect(renderTranslate(messageFrom(translated('pt')))).toBeNull();
		});

		it('should offer the action when a translation exists only in another language', () => {
			expect(renderTranslate(messageFrom(translated('es')))).not.toBeNull();
		});

		it('should not offer the action when an attachment is already translated', () => {
			const attachments = [{ translations: { pt: 'texto' } }] as unknown as IMessage['attachments'];

			expect(renderTranslate(messageFrom({ attachments }))).toBeNull();
		});

		it('should offer the action to bring the translation back on a message that shows its original', () => {
			const message = messageFrom({ ...translated('pt'), autoTranslateShowInverse: true });

			expect(renderTranslate(message)).not.toBeNull();
		});

		it('should request a translation to the language of the subscription', async () => {
			const message = messageFrom();
			Messages.state.store(message);

			renderTranslate(message)?.action(undefined as never);

			await waitFor(() => expect(translateMessage).toHaveBeenCalledWith({ messageId: 'message-id', targetLanguage: 'pt' }));
			expect(AutoTranslate.messageIdsToWait['message-id']).toBe(true);
			expect(Messages.state.get('message-id')).toMatchObject({ autoTranslateFetching: true, autoTranslateShowInverse: true });
		});

		it('should leave the other messages alone', () => {
			const message = messageFrom();
			Messages.state.store(message);
			Messages.state.store(messageFrom({ _id: 'other-message-id' }));

			renderTranslate(message)?.action(undefined as never);

			expect(Messages.state.get('other-message-id')).not.toHaveProperty('autoTranslateFetching');
			expect(Messages.state.get('other-message-id')).not.toHaveProperty('autoTranslateShowInverse');
		});

		it('should not request a translation that the message already has', () => {
			const message = messageFrom({ ...translated('pt'), autoTranslateShowInverse: true });
			Messages.state.store(message);

			renderTranslate(message)?.action(undefined as never);

			expect(translateMessage).not.toHaveBeenCalled();
			expect(Messages.state.get('message-id')).not.toHaveProperty('autoTranslateShowInverse');
		});

		describe('thread reply (not stored, served from React Query)', () => {
			it('should toggle the autoTranslateShowInverse flag on the thread messages cache, not only the legacy store', () => {
				const message = replyInCache({ ...translated('pt'), autoTranslateShowInverse: true });
				const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
				seedThreadReplyCache(queryClient, message);

				renderTranslate(message, {}, wrapperWith({ queryClient }))?.action(undefined as never);

				expect(translateMessage).not.toHaveBeenCalled();
				expect(Messages.state.get('message-id')).toBeUndefined();

				const data = queryClient.getQueryData<ThreadMessagesInfiniteData>(threadMessagesKey());
				expect(data?.pages[0].items[0]).not.toHaveProperty('autoTranslateShowInverse');
			});

			it('should request a translation and set the fetching + inverse flags on the thread messages cache for an untranslated reply', async () => {
				const message = replyInCache();
				const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
				seedThreadReplyCache(queryClient, message);

				renderTranslate(message, {}, wrapperWith({ queryClient }))?.action(undefined as never);

				await waitFor(() => expect(translateMessage).toHaveBeenCalledWith({ messageId: 'message-id', targetLanguage: 'pt' }));

				const data = queryClient.getQueryData<ThreadMessagesInfiniteData>(threadMessagesKey());
				expect(data?.pages[0].items[0]).toMatchObject({ autoTranslateFetching: true, autoTranslateShowInverse: true });
			});

			it('should leave the other thread messages alone when toggling a reply', () => {
				const message = replyInCache({ ...translated('pt'), autoTranslateShowInverse: true });
				const otherMessage = replyInCache({ _id: 'other-thread-reply', ...translated('pt'), autoTranslateShowInverse: true });
				const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
				queryClient.setQueryData<ThreadMessagesInfiniteData>(threadMessagesKey(), {
					pages: [{ items: [otherMessage as IThreadMessage, message as IThreadMessage], itemCount: 2 }],
					pageParams: [0],
				});

				renderTranslate(message, {}, wrapperWith({ queryClient }))?.action(undefined as never);

				const data = queryClient.getQueryData<ThreadMessagesInfiniteData>(threadMessagesKey());
				const other = data?.pages[0].items.find((m) => m._id === 'other-thread-reply');
				expect(other).toHaveProperty('autoTranslateShowInverse', true);
			});

			it('should not touch the thread main message cache for a reply', () => {
				const message = replyInCache({ ...translated('pt'), autoTranslateShowInverse: true });
				const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
				seedThreadReplyCache(queryClient, message);
				seedThreadMainMessageCache(queryClient, messageFrom({ _id: THREAD_MAIN_ID }));

				renderTranslate(message, {}, wrapperWith({ queryClient }))?.action(undefined as never);

				const mainMessage = queryClient.getQueryData<IThreadMainMessage>(roomsQueryKeys.threadMainMessage(room._id, THREAD_MAIN_ID));
				expect(mainMessage).not.toHaveProperty('autoTranslateShowInverse');
			});
		});
	});

	describe('useViewOriginalTranslationAction', () => {
		it('should offer the action on a translated message of another user', () => {
			expect(renderViewOriginal(messageFrom(translated('pt')))).toMatchObject({ id: 'view-original' });
		});

		it('should not offer the action on a message with no translation', () => {
			expect(renderViewOriginal(messageFrom())).toBeNull();
		});

		it('should not offer the action on a message that already shows its original', () => {
			expect(renderViewOriginal(messageFrom({ ...translated('pt'), autoTranslateShowInverse: true }))).toBeNull();
		});

		it('should not offer the action on a message of the user', () => {
			expect(renderViewOriginal(messageFrom({ ...translated('pt'), u: { _id: user._id, username: 'me' } }))).toBeNull();
		});

		it('should not offer the action when auto-translate is off for the room', () => {
			const options = { subscription: createFakeSubscription({ autoTranslate: false, autoTranslateLanguage: 'pt' }) };

			expect(renderViewOriginal(messageFrom(translated('pt')), options)).toBeNull();
		});

		it.each([
			['the setting is off', { setting: false }],
			['the user lacks the permission', { permission: false }],
		])('should not offer the action when %s', (_case, options) => {
			expect(renderViewOriginal(messageFrom(translated('pt')), {}, wrapperWith(options))).toBeNull();
		});

		it('should leave the other messages alone', () => {
			const message = messageFrom(translated('pt'));
			Messages.state.store(message);
			Messages.state.store(messageFrom({ _id: 'other-message-id' }));

			renderViewOriginal(message)?.action(undefined as never);

			expect(Messages.state.get('other-message-id')).not.toHaveProperty('autoTranslateShowInverse');
		});

		it('should show the original without a new translation request', () => {
			const message = messageFrom(translated('pt'));
			Messages.state.store(message);

			renderViewOriginal(message)?.action(undefined as never);

			expect(translateMessage).not.toHaveBeenCalled();
			expect(Messages.state.get('message-id')).toMatchObject({ autoTranslateShowInverse: true });
		});

		describe('thread reply (not stored, served from React Query)', () => {
			it('should set the autoTranslateShowInverse flag on the thread messages cache, not only the legacy store', () => {
				const message = replyInCache(translated('pt'));
				const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
				seedThreadReplyCache(queryClient, message);

				renderViewOriginal(message, {}, wrapperWith({ queryClient }))?.action(undefined as never);

				expect(translateMessage).not.toHaveBeenCalled();
				expect(Messages.state.get('message-id')).toBeUndefined();

				const data = queryClient.getQueryData<ThreadMessagesInfiniteData>(threadMessagesKey());
				expect(data?.pages[0].items[0]).toMatchObject({ autoTranslateShowInverse: true });
			});
		});

		describe('thread main message (not stored, served from React Query)', () => {
			it('should set the autoTranslateShowInverse flag on the thread main message cache', () => {
				const message = messageFrom({ rid: room._id, ...translated('pt') });
				const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
				seedThreadMainMessageCache(queryClient, message);

				renderViewOriginal(message, {}, wrapperWith({ queryClient }))?.action(undefined as never);

				expect(translateMessage).not.toHaveBeenCalled();
				expect(Messages.state.get('message-id')).toBeUndefined();

				const mainMessage = queryClient.getQueryData<IThreadMainMessage>(roomsQueryKeys.threadMainMessage(room._id, message._id));
				expect(mainMessage).toMatchObject({ autoTranslateShowInverse: true });
			});

			it('should not seed a thread main message cache entry when the message is not part of a thread cache', () => {
				const message = messageFrom({ rid: room._id, ...translated('pt') });
				const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

				renderViewOriginal(message, {}, wrapperWith({ queryClient }))?.action(undefined as never);

				expect(queryClient.getQueryData(roomsQueryKeys.threadMainMessage(room._id, message._id))).toBeUndefined();
			});
		});
	});
});
