import { after, before, beforeEach, describe, it, mock } from 'node:test';

import { mockModel } from '@rocket.chat/models/testing';
import { expect } from 'chai';
import sinon from 'sinon';

const mockLivechatPriority = {
	upsertDefaults: sinon.stub(),
	estimatedDocumentCount: sinon.stub(),
	insertMany: sinon.stub(),
};

let createDefaultPriorities: () => Promise<void>;

describe('createDefaultPriorities', () => {
	before(async () => {
		mockModel('LivechatPriority', mockLivechatPriority);
		({ createDefaultPriorities } = await import('./priorities'));
	});

	after(() => mock.restoreAll());

	beforeEach(() => {
		mockLivechatPriority.upsertDefaults.resetHistory();
		mockLivechatPriority.estimatedDocumentCount.resetHistory();
		mockLivechatPriority.insertMany.resetHistory();
	});

	it('seeds defaults through a single upsertDefaults call', async () => {
		await createDefaultPriorities();

		expect(mockLivechatPriority.upsertDefaults.calledOnce).to.be.true;
		const [defaults] = mockLivechatPriority.upsertDefaults.firstCall.args as [Array<{ i18n: string }>];
		expect(defaults).to.have.lengthOf(5);
		expect(defaults.map((p) => p.i18n)).to.deep.equal(['Lowest', 'Low', 'Medium', 'High', 'Highest']);
	});

	it('never reads the collection size first (the racy check-then-insert path)', async () => {
		await createDefaultPriorities();

		expect(mockLivechatPriority.estimatedDocumentCount.called).to.be.false;
	});

	it('never falls back to insertMany (the racy insert path)', async () => {
		await createDefaultPriorities();

		expect(mockLivechatPriority.insertMany.called).to.be.false;
	});

	it('is idempotent under repeated calls — every call forwards to upsertDefaults', async () => {
		await Promise.all([createDefaultPriorities(), createDefaultPriorities(), createDefaultPriorities()]);

		expect(mockLivechatPriority.upsertDefaults.callCount).to.equal(3);
	});
});
