import { after, before, beforeEach, describe, it, mock } from 'node:test';

import { mockModel } from '@rocket.chat/models/testing';
import { expect } from 'chai';
import sinon from 'sinon';

const modelsMock = {
	LivechatContacts: {
		insertContact: sinon.stub(),
	},
};

let createContact: any;

describe('createContact', () => {
	before(async () => {
		mock.module('./getAllowedCustomFields', {
			exports: {
				getAllowedCustomFields: sinon.stub().resolves([]),
			},
		});
		mock.module('./validateContactManager', {
			exports: {
				validateContactManager: sinon.stub(),
			},
		});
		mock.module('./validateCustomFields', {
			exports: {
				validateCustomFields: sinon.stub().returnsArg(1),
			},
		});
		({ createContact } = await import('./createContact'));
	});

	after(() => mock.restoreAll());

	before(() => {
		mockModel('LivechatContacts', modelsMock.LivechatContacts);
	});

	beforeEach(() => {
		modelsMock.LivechatContacts.insertContact.reset();
		modelsMock.LivechatContacts.insertContact.resolves('contactId');
	});

	it('should persist valid email and phone entries', async () => {
		await createContact({
			name: 'John',
			emails: ['john@x.com'],
			phones: ['+5511999'],
			unknown: false,
			shouldValidateCustomFields: false,
		});

		expect(modelsMock.LivechatContacts.insertContact.calledOnce).to.be.true;
		expect(modelsMock.LivechatContacts.insertContact.firstCall.args[0]).to.deep.include({
			name: 'John',
			emails: [{ address: 'john@x.com' }],
			phones: [{ phoneNumber: '+5511999' }],
		});
	});

	it('should not store blank email entries produced by empty string tokens', async () => {
		await createContact({
			name: 'John',
			emails: [''],
			phones: [''],
			unknown: false,
			shouldValidateCustomFields: false,
		});

		expect(modelsMock.LivechatContacts.insertContact.firstCall.args[0]).to.deep.include({
			name: 'John',
			emails: [],
			phones: [],
		});
	});

	it('should trim each identifier and drop the empty ones', async () => {
		await createContact({
			name: 'Jane',
			emails: ['  jane@x.com  ', '   ', 'bob@x.com'],
			phones: ['  +5511  ', ''],
			unknown: false,
			shouldValidateCustomFields: false,
		});

		expect(modelsMock.LivechatContacts.insertContact.firstCall.args[0]).to.deep.include({
			emails: [{ address: 'jane@x.com' }, { address: 'bob@x.com' }],
			phones: [{ phoneNumber: '+5511' }],
		});
	});

	it('should keep phone numbers that contain internal whitespace (formatted numbers)', async () => {
		await createContact({
			name: 'Carol',
			phones: ['+55 11 9999 0000'],
			unknown: false,
			shouldValidateCustomFields: false,
		});

		expect(modelsMock.LivechatContacts.insertContact.firstCall.args[0]).to.deep.include({
			phones: [{ phoneNumber: '+55 11 9999 0000' }],
		});
	});

	it('should omit the emails/phones fields entirely when neither is provided', async () => {
		await createContact({
			name: 'Anon',
			unknown: false,
			shouldValidateCustomFields: false,
		});

		const inserted = modelsMock.LivechatContacts.insertContact.firstCall.args[0];
		expect(inserted).to.not.have.property('emails');
		expect(inserted).to.not.have.property('phones');
	});
});
