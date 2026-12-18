import { after, before, describe, it } from 'node:test';

import type { ILivechatVideoConference } from '@rocket.chat/core-typings';
import { expect } from 'chai';
import sinon from 'sinon';

import { availabilityErrors } from '../../../lib/videoConference/constants';
import { createFakeOmnichannelRoom, createFakeUser } from '../../../tests/mocks/data';
import {
	appManagedCalls,
	appsWithProviderManager,
	buildDirectCall,
	buildMember,
	cloneFixture,
	createService,
	providerCapabilities,
	resetAll,
} from './testHarness';

// A livechat call record the way `findOneById` hands it back: a copy per read, like the database answers.
const fixture: ILivechatVideoConference = {
	...buildDirectCall([buildMember({ _id: 'agent' })], { createdBy: { _id: 'agent', username: 'agent.user', name: 'Agent' } }),
	type: 'livechat',
} as ILivechatVideoConference;

// The apps-engine provider manager, faithful to the real one for a URL-based app provider: it generates a URL
// and customizes it. For an embedded (core-registered) provider it would throw `VideoConfProviderNotRegisteredError`,
// which is exactly the bug — the tests below prove that path is no longer reached.
const providerManager = {
	onNewVideoConference: sinon.stub().resolves(),
	generateUrl: sinon.stub().resolves('https://meet.example.com/call1'),
	customizeUrl: sinon.stub().callsFake(async (_provider: string, { url }: { url: string }) => `${url}?guest=1`),
};

const sendMessageStub = sinon.stub().resolves({ _id: 'msg1' });

/** The videoConfProviders stub the service reads, configured for a single active provider. */
const providersWith = (activeProvider: string | undefined, isAvailable = true) => ({
	videoConfProviders: {
		hasAnyProvider: () => !!activeProvider,
		getActiveProvider: () => activeProvider,
		isProviderAvailable: () => isAvailable,
		getProviderCapabilities: () => providerCapabilities.current,
		getProviderAppId: () => undefined,
		getProviderList: () => [],
	},
});

const joinUrlsIn = (blocks: { elements?: { url?: string }[] }[]) => blocks.flatMap(({ elements = [] }) => elements.map(({ url }) => url));

describe('VideoConfService: starting a livechat call with an embedded provider', () => {
	let service: any;
	let createLivechat: sinon.SinonStub;

	before(() => {
		// `LIVEKIT_CAPABILITIES` sets `embedded: true`; this is what makes the provider "embedded".
		providerCapabilities.current = { embedded: true };
		createLivechat = sinon.stub().resolves('call1');

		const VideoConfService = createService({
			models: {
				Rooms: { findOneById: sinon.stub().resolves(createFakeOmnichannelRoom({ _id: 'room1', fname: 'Visitor' })) },
				Users: {
					findOneById: sinon.stub().resolves(createFakeUser({ _id: 'agent', username: 'agent.user', name: 'Agent' })),
				},
				VideoConference: {
					createLivechat,
					findOneById: sinon.stub().callsFake(async () => cloneFixture(fixture)),
					setUrlById: sinon.stub().resolves(),
					setMessageById: sinon.stub().resolves(),
				},
			},
			overrides: {
				'@rocket.chat/apps': appsWithProviderManager(providerManager),
				'../../lib/videoConfProviders': providersWith('livekit'),
				'../../lib/videoConfTypes': appManagedCalls,
				'../../lib/messages/sendMessage': { sendMessage: sendMessageStub },
			},
		});
		service = new VideoConfService();
	});

	after(() => {
		providerCapabilities.current = undefined;
		resetAll(createLivechat, sendMessageStub, providerManager.generateUrl, providerManager.customizeUrl);
	});

	it('rejects with a clear availability error and creates no record or room message', async () => {
		await expect(service.create({ type: 'livechat', rid: 'room1', createdBy: 'agent', providerName: 'livekit' })).to.be.rejectedWith(
			availabilityErrors.NOT_AVAILABLE_FOR_LIVECHAT,
		);

		// The refusal happens before `createLivechat`, so nothing dangling is left behind.
		expect(createLivechat.called).to.be.false;
		expect(sendMessageStub.called).to.be.false;
		// The apps-engine provider manager — the source of the original `VideoConfProviderNotRegisteredError` — is
		// never reached.
		expect(providerManager.generateUrl.called).to.be.false;
		expect(providerManager.customizeUrl.called).to.be.false;
	});
});

describe('VideoConfService: starting a livechat call with a URL-based provider (control)', () => {
	let service: any;

	before(() => {
		// No `embedded` capability: a URL-based app provider, the path the existing test already covers.
		providerCapabilities.current = undefined;

		const VideoConfService = createService({
			models: {
				Rooms: { findOneById: sinon.stub().resolves(createFakeOmnichannelRoom({ _id: 'room1', fname: 'Visitor' })) },
				Users: {
					findOneById: sinon.stub().resolves(createFakeUser({ _id: 'agent', username: 'agent.user', name: 'Agent' })),
				},
				VideoConference: {
					createLivechat: sinon.stub().resolves('call1'),
					findOneById: sinon.stub().callsFake(async () => cloneFixture(fixture)),
					setUrlById: sinon.stub().resolves(),
					setMessageById: sinon.stub().resolves(),
				},
			},
			overrides: {
				'@rocket.chat/apps': appsWithProviderManager(providerManager),
				'../../lib/videoConfProviders': providersWith('test'),
				'../../lib/videoConfTypes': appManagedCalls,
				'../../lib/messages/sendMessage': { sendMessage: sendMessageStub },
			},
		});
		service = new VideoConfService();
	});

	after(() => {
		providerCapabilities.current = undefined;
		resetAll(sendMessageStub, providerManager.generateUrl, providerManager.customizeUrl);
	});

	it('still resolves, generating a join URL the visitor can open', async () => {
		const result = await service.create({ type: 'livechat', rid: 'room1', createdBy: 'agent', providerName: 'test' });

		expect(result).to.deep.equal({ type: 'livechat', callId: 'call1' });
		expect(sendMessageStub.calledOnce).to.be.true;
		expect(joinUrlsIn(sendMessageStub.firstCall.args[1].blocks)).to.deep.equal(['https://meet.example.com/call1?guest=1']);
	});
});

describe('VideoConfService: diagnosing the provider for a livechat room', () => {
	let service: any;
	let roomsFindOneById: sinon.SinonStub;
	let broadcast: sinon.SinonStub;

	before(() => {
		providerCapabilities.current = { embedded: true };
		roomsFindOneById = sinon.stub();
		broadcast = sinon.stub().resolves();

		const VideoConfService = createService({
			broadcast,
			models: {
				Rooms: { findOneById: roomsFindOneById },
				Users: {
					findOneById: sinon
						.stub()
						.resolves(createFakeUser({ _id: 'agent', username: 'agent.user', name: 'Agent', roles: ['user'], language: 'en' })),
				},
			},
			overrides: {
				'../../lib/videoConfProviders': providersWith('livekit'),
			},
		});
		service = new VideoConfService();
	});

	after(() => {
		providerCapabilities.current = undefined;
		resetAll(broadcast);
		roomsFindOneById.resetHistory();
	});

	it('surfaces the livechat refusal when the active provider is embedded', async () => {
		roomsFindOneById.resolves(createFakeOmnichannelRoom({ _id: 'room1', fname: 'Visitor' }));

		const message = await service.diagnoseProvider('agent', 'room1');

		expect(message).to.equal(availabilityErrors.NOT_AVAILABLE_FOR_LIVECHAT);
		// The diagnosis reaches the agent as an ephemeral message rather than a silent `undefined`.
		expect(broadcast.calledWith('notify.ephemeralMessage', 'agent', 'room1', { msg: availabilityErrors.NOT_AVAILABLE_FOR_LIVECHAT })).to.be
			.true;
	});

	it('reports nothing when an embedded provider serves a non-livechat room', async () => {
		roomsFindOneById.resolves({ _id: 'room2', t: 'c' });

		const message = await service.diagnoseProvider('agent', 'room2');

		expect(message).to.be.undefined;
	});
});
