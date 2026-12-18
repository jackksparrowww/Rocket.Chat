import { after, before, beforeEach, describe, it, mock } from 'node:test';

import { ClientSafeError } from '@rocket.chat/core-services';
import type { IRoutingMethod, RoutingMethodConfig, SelectedAgent } from '@rocket.chat/core-typings';
import { mockModel } from '@rocket.chat/models/testing';
import { expect } from 'chai';
import moment from 'moment';
import sinon from 'sinon';

// Shared mocks
const modelsMock = {
	LivechatRooms: {
		findOneById: sinon.stub(),
		removeAgentByRoomId: sinon.stub(),
	},
	LivechatInquiry: {
		queueInquiry: sinon.stub(),
	},
	Subscriptions: {
		findByRoomId: sinon.stub(),
	},
};

class MockLogger {
	debug() {
		return null;
	}

	error() {
		return null;
	}

	warn() {
		return null;
	}

	info() {
		return null;
	}
}

const settingsGet = sinon.stub();
const callbacksRun = sinon.stub();
const notifyOnLivechatInquiryChanged = sinon.stub();
const notifyOnLivechatInquiryChangedById = sinon.stub();

// EE scheduling mock - the terminal of the fix chain
const scheduleInquiry = sinon.stub();

// Helper stubs (dispatchInquiryQueued is a no-op so only the direct hook call fires)
const dispatchInquiryQueued = sinon.stub();
const dispatchAgentDelegated = sinon.stub();
const updateChatDepartment = sinon.stub();
const removeAgentFromSubscription = sinon.stub();

let RoutingManager: typeof import('../../../../server/lib/omnichannel/RoutingManager').RoutingManager;

class AutoSelectionMethod implements IRoutingMethod {
	config: RoutingMethodConfig;

	constructor() {
		this.config = {
			previewRoom: false,
			showConnecting: true,
			showQueue: false,
			showQueueLink: false,
			returnQueue: false,
			enableTriggerAction: false,
			autoAssignAgent: true,
		};
	}

	getNextAgent(): Promise<SelectedAgent | null | undefined> {
		return Promise.resolve(null);
	}
}

describe('afterInquiryQueued chain: RoutingManager.unassignAgent -> EE scheduleInquiry', () => {
	before(async () => {
		mock.module('@rocket.chat/apps', { exports: { Apps: { self: undefined }, AppEvents: {} } });
		mock.module('@rocket.chat/core-services', {
			exports: {
				api: { broadcast: sinon.stub() },
				Message: { saveSystemMessage: sinon.stub() },
				ClientSafeError,
			},
		});
		mock.module('@rocket.chat/logger', { exports: { Logger: MockLogger } });
		mock.module('@rocket.chat/omni-core', { exports: { getDepartmentAgentUsernames: sinon.stub().resolves([]) } });

		// Shared settings mock - covers both RoutingManager and the EE patch
		mock.module('../../../../server/settings', { exports: { settings: { get: settingsGet } } });
		mock.module('../../../../server/lib/callbacks', { exports: { callbacks: { run: callbacksRun } } });
		mock.module('../../../../server/lib/notifyListener', {
			exports: { notifyOnLivechatInquiryChanged, notifyOnLivechatInquiryChangedById },
		});
		mock.module('../../../../server/lib/omnichannel/conditionalLockAgent', {
			exports: { conditionalLockAgent: sinon.stub().resolves({ acquired: true, required: false, unlock: sinon.stub() }) },
		});
		mock.module('../../../../server/lib/omnichannel/Helper', {
			exports: {
				dispatchInquiryQueued,
				dispatchAgentDelegated,
				updateChatDepartment,
				removeAgentFromSubscription,
				forwardRoomToAgent: sinon.stub(),
				forwardRoomToDepartment: sinon.stub(),
				createLivechatSubscription: sinon.stub(),
				allowAgentSkipQueue: sinon.stub().resolves(false),
			},
		});
		// mocks for side-effecting imports of the REAL hooks.ts module (only afterInquiryQueued is actually used)
		mock.module('../../../../server/lib/omnichannel/utils', { exports: { setUserStatusLivechat: sinon.stub() } });
		mock.module('../../../../server/hooks/omnichannel/sendToCRM', { exports: { sendToCRM: sinon.stub() } });

		// EE QueueInactivityMonitor mock - terminal of the chain
		mock.module('../../lib/omnichannel/QueueInactivityMonitor', {
			exports: { OmnichannelQueueInactivityMonitor: { scheduleInquiry } },
		});

		// NOTE: '../../../../server/lib/omnichannel/hooks' is intentionally NOT mocked so the real
		// makeFunction-based afterInquiryQueued hook (and the EE patch applied to it) is exercised.

		({ RoutingManager } = await import('../../../../server/lib/omnichannel/RoutingManager'));
		RoutingManager.registerMethod('Auto_Selection_Test', AutoSelectionMethod);

		// Importing the EE patch module applies afterInquiryQueued.patch(...) to the real hook
		await import('./afterInquiryQueued');
	});

	after(() => mock.restoreAll());

	before(() => {
		mockModel('LivechatRooms', modelsMock.LivechatRooms);
		mockModel('LivechatInquiry', modelsMock.LivechatInquiry);
		mockModel('Subscriptions', modelsMock.Subscriptions);
	});

	beforeEach(() => {
		Object.values(modelsMock).forEach((model) => Object.values(model).forEach((stub) => stub.reset()));
		[
			settingsGet,
			callbacksRun,
			notifyOnLivechatInquiryChanged,
			notifyOnLivechatInquiryChangedById,
			scheduleInquiry,
			dispatchInquiryQueued,
			dispatchAgentDelegated,
			updateChatDepartment,
			removeAgentFromSubscription,
		].forEach((stub) => stub.reset());

		modelsMock.LivechatRooms.findOneById.resolves({
			_id: 'room-id',
			open: true,
			departmentId: 'old-dep',
			servedBy: { _id: 'agent-1', username: 'agent1' },
			lastMessage: { msg: 'hi' },
			v: { token: 'visitor-token' },
		});
		modelsMock.LivechatRooms.removeAgentByRoomId.resolves({});
		modelsMock.Subscriptions.findByRoomId.returns([]);
		updateChatDepartment.resolves(undefined);
		dispatchAgentDelegated.resolves(undefined);
		dispatchInquiryQueued.resolves(undefined);

		settingsGet.callsFake((key: string) => {
			if (key === 'Livechat_Routing_Method') {
				return 'Auto_Selection_Test';
			}
			if (key === 'Livechat_max_queue_wait_time') {
				return 1;
			}
			return false;
		});
	});

	it('schedules the queue-inactivity auto-close job when an auto-assigned chat is queued by unassignAgent', async () => {
		const updatedAt = new Date('2024-01-01T00:00:00.000Z');
		const queuedInquiry = { _id: 'inquiry-id', rid: 'room-id', department: 'new-dep', _updatedAt: updatedAt };
		modelsMock.LivechatInquiry.queueInquiry.resolves(queuedInquiry);

		const result = await RoutingManager.unassignAgent(
			{ _id: 'inquiry-id', rid: 'room-id', department: 'old-dep' } as any,
			'new-dep',
			true,
			null,
		);

		expect(result).to.be.true;
		// The fix chain: queueInquiry -> afterInquiryQueued (real hook + EE patch) -> scheduleInquiry
		expect(modelsMock.LivechatInquiry.queueInquiry.calledOnceWithExactly('inquiry-id', { msg: 'hi' }, null)).to.be.true;
		expect(scheduleInquiry.calledOnce).to.be.true;
		const expectedTime = new Date(moment(updatedAt).add(1, 'minutes').format());
		expect(scheduleInquiry.firstCall.args[0]).to.equal('inquiry-id');
		expect(scheduleInquiry.firstCall.args[1].getTime()).to.equal(expectedTime.getTime());
	});

	it('does NOT schedule a job when shouldQueue=false (no model-level queueing)', async () => {
		await RoutingManager.unassignAgent({ _id: 'inquiry-id', rid: 'room-id', department: 'old-dep' } as any, 'new-dep', false, null);

		expect(modelsMock.LivechatInquiry.queueInquiry.notCalled).to.be.true;
		expect(scheduleInquiry.notCalled).to.be.true;
		// updateChatDepartment mutates inquiry.department to the target department before dispatch
		expect(dispatchInquiryQueued.calledOnceWithExactly({ _id: 'inquiry-id', rid: 'room-id', department: 'new-dep' })).to.be.true;
	});

	it('does NOT schedule a job when Livechat_max_queue_wait_time <= 0 (EE guard preserved)', async () => {
		settingsGet.callsFake((key: string) => {
			if (key === 'Livechat_max_queue_wait_time') {
				return -1;
			}
			if (key === 'Livechat_Routing_Method') {
				return 'Auto_Selection_Test';
			}
			return false;
		});
		const queuedInquiry = { _id: 'inquiry-id', rid: 'room-id', department: 'new-dep', _updatedAt: new Date() };
		modelsMock.LivechatInquiry.queueInquiry.resolves(queuedInquiry);

		await RoutingManager.unassignAgent({ _id: 'inquiry-id', rid: 'room-id', department: 'old-dep' } as any, 'new-dep', true, null);

		// The hook still fires (fix), but the EE func no-ops on timer <= 0
		expect(modelsMock.LivechatInquiry.queueInquiry.calledOnce).to.be.true;
		expect(scheduleInquiry.notCalled).to.be.true;
	});
});
