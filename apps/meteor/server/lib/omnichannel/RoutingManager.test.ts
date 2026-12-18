import { after, before, beforeEach, describe, it, mock } from 'node:test';

import { ClientSafeError } from '@rocket.chat/core-services';
import type { IRoutingMethod, RoutingMethodConfig, SelectedAgent } from '@rocket.chat/core-typings';
import { mockModel } from '@rocket.chat/models/testing';
import { expect } from 'chai';
import sinon from 'sinon';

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

const afterInquiryQueuedStub = sinon.stub();
const afterTakeInquiryStub = sinon.stub();
const beforeDelegateAgentStub = sinon.stub();

const dispatchInquiryQueued = sinon.stub();
const dispatchAgentDelegated = sinon.stub();
const updateChatDepartment = sinon.stub();
const removeAgentFromSubscription = sinon.stub();

const emptyAsyncIterable = (): { u: { _id: string; username: string } }[] => [];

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

class ManualSelectionMethod implements IRoutingMethod {
	config: RoutingMethodConfig;

	constructor() {
		this.config = {
			previewRoom: true,
			showConnecting: true,
			showQueue: true,
			showQueueLink: false,
			returnQueue: true,
			enableTriggerAction: false,
			autoAssignAgent: false,
		};
	}

	getNextAgent(): Promise<SelectedAgent | null | undefined> {
		return Promise.resolve(undefined);
	}
}

let RoutingManager: typeof import('./RoutingManager').RoutingManager;

describe('RoutingManager.unassignAgent', () => {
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
		mock.module('../../settings', { exports: { settings: { get: settingsGet } } });
		mock.module('../callbacks', { exports: { callbacks: { run: callbacksRun } } });
		mock.module('../notifyListener', {
			exports: {
				notifyOnLivechatInquiryChanged,
				notifyOnLivechatInquiryChangedById,
			},
		});
		mock.module('./conditionalLockAgent', {
			exports: { conditionalLockAgent: sinon.stub().resolves({ acquired: true, required: false, unlock: sinon.stub() }) },
		});
		mock.module('./hooks', {
			exports: {
				afterInquiryQueued: afterInquiryQueuedStub,
				afterTakeInquiry: afterTakeInquiryStub,
				beforeDelegateAgent: beforeDelegateAgentStub,
			},
		});
		mock.module('./Helper', {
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

		({ RoutingManager } = await import('./RoutingManager'));
		RoutingManager.registerMethod('Auto_Selection_Test', AutoSelectionMethod);
		RoutingManager.registerMethod('Manual_Selection_Test', ManualSelectionMethod);
	});

	after(() => mock.restoreAll());

	before(() => {
		mockModel('LivechatRooms', modelsMock.LivechatRooms);
		mockModel('LivechatInquiry', modelsMock.LivechatInquiry);
		mockModel('Subscriptions', modelsMock.Subscriptions);
	});

	let inquiry: any;
	let room: any;
	const queuedInquiry = { _id: 'inquiry-id', rid: 'room-id', department: 'new-dep', _updatedAt: new Date('2024-01-01T00:00:00Z') };

	beforeEach(() => {
		Object.values(modelsMock).forEach((model) => Object.values(model).forEach((stub) => stub.reset()));
		[
			settingsGet,
			callbacksRun,
			notifyOnLivechatInquiryChanged,
			notifyOnLivechatInquiryChangedById,
			afterInquiryQueuedStub,
			afterTakeInquiryStub,
			beforeDelegateAgentStub,
			dispatchInquiryQueued,
			dispatchAgentDelegated,
			updateChatDepartment,
			removeAgentFromSubscription,
		].forEach((stub) => stub.reset());

		room = {
			_id: 'room-id',
			open: true,
			departmentId: 'old-dep',
			servedBy: { _id: 'agent-1', username: 'agent1' },
			lastMessage: { msg: 'hi' },
			v: { token: 'visitor-token' },
		};
		inquiry = { _id: 'inquiry-id', rid: 'room-id', department: 'old-dep' };

		modelsMock.LivechatRooms.findOneById.resolves(room);
		modelsMock.LivechatRooms.removeAgentByRoomId.resolves({});
		modelsMock.LivechatInquiry.queueInquiry.resolves(queuedInquiry);
		modelsMock.Subscriptions.findByRoomId.returns(emptyAsyncIterable());
		updateChatDepartment.resolves(undefined);
		dispatchAgentDelegated.resolves(undefined);
		dispatchInquiryQueued.resolves(undefined);
		afterInquiryQueuedStub.resolves(undefined);
	});

	it('should invoke afterInquiryQueued once when shouldQueue=true with an auto-assignment routing method', async () => {
		settingsGet.returns('Auto_Selection_Test');

		const result = await RoutingManager.unassignAgent(inquiry, 'new-dep', true, null);

		expect(result).to.be.true;
		expect(modelsMock.LivechatInquiry.queueInquiry.calledOnceWithExactly('inquiry-id', room.lastMessage, null)).to.be.true;
		expect(afterInquiryQueuedStub.calledOnceWithExactly(queuedInquiry)).to.be.true;
		expect(notifyOnLivechatInquiryChanged.calledOnce).to.be.true;
		expect(notifyOnLivechatInquiryChanged.firstCall.args[0]).to.equal(queuedInquiry);
		expect(notifyOnLivechatInquiryChanged.firstCall.args[1]).to.equal('updated');
		expect(notifyOnLivechatInquiryChanged.firstCall.args[2].status).to.equal('queued');
		expect(notifyOnLivechatInquiryChanged.firstCall.args[2].takenAt).to.be.undefined;
		expect(notifyOnLivechatInquiryChanged.firstCall.args[2].queuedAt).to.be.an.instanceof(Date);
		expect(afterInquiryQueuedStub.calledBefore(notifyOnLivechatInquiryChanged)).to.be.true;
		expect(dispatchInquiryQueued.calledOnceWithExactly(queuedInquiry)).to.be.true;
	});

	it('should invoke afterInquiryQueued once when shouldQueue=true with a manual routing method', async () => {
		settingsGet.returns('Manual_Selection_Test');

		const result = await RoutingManager.unassignAgent(inquiry, 'new-dep', true, null);

		expect(result).to.be.true;
		expect(modelsMock.LivechatInquiry.queueInquiry.calledOnce).to.be.true;
		expect(afterInquiryQueuedStub.calledOnceWithExactly(queuedInquiry)).to.be.true;
		expect(afterInquiryQueuedStub.calledBefore(notifyOnLivechatInquiryChanged)).to.be.true;
	});

	it('should not invoke afterInquiryQueued when shouldQueue=false', async () => {
		settingsGet.returns('Auto_Selection_Test');

		const result = await RoutingManager.unassignAgent(inquiry, 'new-dep', false, null);

		expect(result).to.be.true;
		expect(modelsMock.LivechatInquiry.queueInquiry.notCalled).to.be.true;
		expect(afterInquiryQueuedStub.notCalled).to.be.true;
		expect(notifyOnLivechatInquiryChanged.notCalled).to.be.true;
		expect(dispatchInquiryQueued.calledOnceWithExactly(inquiry)).to.be.true;
	});

	it('should not invoke afterInquiryQueued when queueInquiry returns null', async () => {
		settingsGet.returns('Auto_Selection_Test');
		modelsMock.LivechatInquiry.queueInquiry.resolves(null);

		const result = await RoutingManager.unassignAgent(inquiry, 'new-dep', true, null);

		expect(result).to.be.true;
		expect(modelsMock.LivechatInquiry.queueInquiry.calledOnce).to.be.true;
		expect(afterInquiryQueuedStub.notCalled).to.be.true;
		expect(notifyOnLivechatInquiryChanged.notCalled).to.be.true;
		expect(dispatchInquiryQueued.calledOnceWithExactly(inquiry)).to.be.true;
	});

	it('should return false and not queue when the room is already closed', async () => {
		settingsGet.returns('Auto_Selection_Test');
		modelsMock.LivechatRooms.findOneById.resolves({ ...room, open: false });

		const result = await RoutingManager.unassignAgent(inquiry, 'new-dep', true, null);

		expect(result).to.be.false;
		expect(modelsMock.LivechatInquiry.queueInquiry.notCalled).to.be.true;
		expect(afterInquiryQueuedStub.notCalled).to.be.true;
		expect(dispatchInquiryQueued.notCalled).to.be.true;
	});

	it('should pass the defaultAgent to queueInquiry when provided', async () => {
		settingsGet.returns('Auto_Selection_Test');
		const defaultAgent = { agentId: 'agent-2', username: 'agent2' };

		await RoutingManager.unassignAgent(inquiry, 'new-dep', true, defaultAgent);

		expect(modelsMock.LivechatInquiry.queueInquiry.calledOnceWithExactly('inquiry-id', room.lastMessage, defaultAgent)).to.be.true;
		expect(afterInquiryQueuedStub.calledOnceWithExactly(queuedInquiry)).to.be.true;
	});
});
