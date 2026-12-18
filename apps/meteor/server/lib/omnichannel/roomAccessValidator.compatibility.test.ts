import { after, before, beforeEach, describe, it, mock } from 'node:test';

import { LivechatInquiryStatus } from '@rocket.chat/core-typings';
import { mockModel } from '@rocket.chat/models/testing';
import { expect } from 'chai';
import sinon from 'sinon';

const modelsMock = {
	LivechatInquiry: {
		findOne: sinon.stub(),
	},
	LivechatDepartmentAgents: {
		findByAgentId: sinon.stub(),
	},
	LivechatDepartment: {
		findEnabledInIds: sinon.stub(),
	},
};

const hasAnyRole = sinon.stub();
const hasPermissionAsync = sinon.stub();
const routingManager = {
	getConfig: sinon.stub(),
};

let validators: typeof import('./roomAccessValidator.compatibility').validators;

describe('roomAccessValidator preview-room validator (Manual Selection)', () => {
	const previewValidatorIndex = 3;
	const user = { _id: 'agent-1' };
	const room = { _id: 'room-1' } as any;

	before(async () => {
		mock.module('@rocket.chat/core-services', {
			exports: {
				Authorization: { hasAnyRole },
			},
		});
		mock.module('../authorization/hasPermission', { exports: { hasPermissionAsync } });
		mock.module('./RoutingManager', { exports: { RoutingManager: routingManager } });

		({ validators } = await import('./roomAccessValidator.compatibility'));
	});

	after(() => mock.restoreAll());

	before(() => {
		mockModel('LivechatInquiry', modelsMock.LivechatInquiry);
		mockModel('LivechatDepartmentAgents', modelsMock.LivechatDepartmentAgents);
		mockModel('LivechatDepartment', modelsMock.LivechatDepartment);
	});

	beforeEach(() => {
		[hasAnyRole, hasPermissionAsync].forEach((s) => s.reset());
		Object.values(modelsMock.LivechatInquiry).forEach((s) => s.reset());
		Object.values(modelsMock.LivechatDepartmentAgents).forEach((s) => s.reset());
		Object.values(modelsMock.LivechatDepartment).forEach((s) => s.reset());
		routingManager.getConfig.reset();

		routingManager.getConfig.returns({ previewRoom: true });
		hasPermissionAsync.resolves(false);
	});

	const captureFilter = (): any => {
		expect(modelsMock.LivechatInquiry.findOne.calledOnce).to.be.true;
		return modelsMock.LivechatInquiry.findOne.firstCall.args[0];
	};

	describe('agent with no enabled department assignments', () => {
		beforeEach(() => {
			hasAnyRole.resolves(false);
			modelsMock.LivechatDepartmentAgents.findByAgentId.returns({ toArray: async () => [] } as any);
			modelsMock.LivechatDepartment.findEnabledInIds.returns({ toArray: async () => [] } as any);
		});

		it('does not emit an empty match-all $or element', async () => {
			await validators[previewValidatorIndex](room, user);
			const filter = captureFilter();

			expect(filter.$or).to.have.lengthOf(2);
			for (const clause of filter.$or) {
				expect(clause).to.not.deep.equal({});
			}
		});

		it('denies access to a foreign department queued conversation', async () => {
			modelsMock.LivechatInquiry.findOne.resolves(null);

			const result = await validators[previewValidatorIndex](room, user);
			expect(result).to.be.false;

			const filter = captureFilter();
			expect(filter.$or.some((c: any) => 'department' in c && c.department.$in)).to.be.false;
		});

		it('grants access to a public-queue (department-less) queued conversation', async () => {
			modelsMock.LivechatInquiry.findOne.resolves({ status: LivechatInquiryStatus.QUEUED });

			const result = await validators[previewValidatorIndex](room, user);
			expect(result).to.be.true;

			const filter = captureFilter();
			expect(filter.$or.some((c: any) => 'department' in c && c.department.$exists === false)).to.be.true;
		});

		it('denies access when the public-queue inquiry is not queued', async () => {
			modelsMock.LivechatInquiry.findOne.resolves({ status: LivechatInquiryStatus.READY });

			const result = await validators[previewValidatorIndex](room, user);
			expect(result).to.be.false;
		});
	});

	describe('agent with enabled department assignments', () => {
		beforeEach(() => {
			hasAnyRole.resolves(false);
			modelsMock.LivechatDepartmentAgents.findByAgentId.returns({ toArray: async () => [{ departmentId: 'dep-a' }] } as any);
			modelsMock.LivechatDepartment.findEnabledInIds.returns({ toArray: async () => [{ _id: 'dep-a' }] } as any);
		});

		it('emits a department $in clause for the agent departments', async () => {
			await validators[previewValidatorIndex](room, user);
			const filter = captureFilter();

			expect(filter.$or).to.have.lengthOf(3);
			const deptClause = filter.$or.find((c: any) => 'department' in c && c.department.$in);
			expect(deptClause).to.deep.equal({ department: { $in: ['dep-a'] } });
		});

		it('grants access to a queued conversation in the agent department', async () => {
			modelsMock.LivechatInquiry.findOne.resolves({ status: LivechatInquiryStatus.QUEUED });

			const result = await validators[previewValidatorIndex](room, user);
			expect(result).to.be.true;
		});

		it('also matches a queued conversation with no department (public queue)', async () => {
			modelsMock.LivechatInquiry.findOne.resolves({ status: LivechatInquiryStatus.QUEUED });

			const result = await validators[previewValidatorIndex](room, user);
			expect(result).to.be.true;

			const filter = captureFilter();
			expect(filter.$or.some((c: any) => 'department' in c && c.department.$exists === false)).to.be.true;
		});
	});

	describe('livechat-manager (no departmentIds computed)', () => {
		beforeEach(() => {
			hasAnyRole.resolves(true);
		});

		it('does not emit an empty match-all $or element', async () => {
			await validators[previewValidatorIndex](room, user);

			expect(modelsMock.LivechatDepartmentAgents.findByAgentId.notCalled).to.be.true;
			expect(modelsMock.LivechatDepartment.findEnabledInIds.notCalled).to.be.true;

			const filter = captureFilter();
			expect(filter.$or).to.have.lengthOf(2);
			for (const clause of filter.$or) {
				expect(clause).to.not.deep.equal({});
			}
		});

		it('restricts the manager preview path to default-agent and public queue only', async () => {
			modelsMock.LivechatInquiry.findOne.resolves(null);

			const result = await validators[previewValidatorIndex](room, user);
			expect(result).to.be.false;
		});
	});

	describe('default agent (contact manager) preview', () => {
		it('grants access to a queued conversation where the user is the default agent', async () => {
			hasAnyRole.resolves(false);
			modelsMock.LivechatDepartmentAgents.findByAgentId.returns({ toArray: async () => [] } as any);
			modelsMock.LivechatDepartment.findEnabledInIds.returns({ toArray: async () => [] } as any);
			modelsMock.LivechatInquiry.findOne.resolves({ status: LivechatInquiryStatus.QUEUED });

			const result = await validators[previewValidatorIndex](room, user);
			expect(result).to.be.true;

			const filter = captureFilter();
			const defaultAgentClause = filter.$or.find((c: any) => c.$and);
			expect(defaultAgentClause).to.deep.equal({
				$and: [{ defaultAgent: { $exists: true } }, { 'defaultAgent.agentId': 'agent-1' }],
			});
		});
	});

	describe('previewRoom disabled (non-Manual-Selection routing)', () => {
		it('returns undefined and does not query the inquiry collection', async () => {
			routingManager.getConfig.returns({ previewRoom: false });

			const result = await validators[previewValidatorIndex](room, user);
			expect(result).to.be.undefined;
			expect(modelsMock.LivechatInquiry.findOne.notCalled).to.be.true;
		});
	});
});
