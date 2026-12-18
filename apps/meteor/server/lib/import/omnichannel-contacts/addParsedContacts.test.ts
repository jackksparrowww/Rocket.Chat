import { after, before, beforeEach, describe, it, mock } from 'node:test';

import { expect } from 'chai';
import sinon from 'sinon';

const addContact = sinon.stub();
const randomId = sinon.stub();

let addParsedContacts: any;

describe('addParsedContacts', () => {
	before(async () => {
		mock.module('@rocket.chat/random', {
			exports: { Random: { id: randomId } },
		});
		({ addParsedContacts } = await import('./addParsedContacts'));
	});

	after(() => mock.restoreAll());

	beforeEach(() => {
		addContact.reset();
		addContact.resolves();
		randomId.reset();
		randomId.returns('fixed-id');
	});

	it('should trim and drop empty email/phone tokens from a name-only row', async () => {
		const count = await addParsedContacts.call({ addContact }, [
			['name', 'emails', 'phones'],
			['John', '', ''],
		]);

		expect(addContact.calledOnce).to.be.true;
		expect(addContact.firstCall.args[0]).to.deep.include({
			name: 'John',
			emails: [],
			phones: [],
		});
		expect(count).to.equal(1);
	});

	it('should trim and drop whitespace-only email/phone tokens', async () => {
		await addParsedContacts.call({ addContact }, [
			['name', 'emails', 'phones'],
			['Jane', '   ', ' \t '],
		]);

		expect(addContact.firstCall.args[0]).to.deep.include({
			name: 'Jane',
			emails: [],
			phones: [],
		});
	});

	it('should trim surrounding whitespace from each token and keep the non-empty ones', async () => {
		await addParsedContacts.call({ addContact }, [
			['name', 'emails', 'phones'],
			['Bob', ' a@b.com ; ; c@d.com ', ' +5511 ; ;'],
		]);

		expect(addContact.firstCall.args[0]).to.deep.include({
			name: 'Bob',
			emails: ['a@b.com', 'c@d.com'],
			phones: ['+5511'],
		});
	});

	it('should preserve single valid email and phone values without regression', async () => {
		await addParsedContacts.call({ addContact }, [
			['name', 'emails', 'phones'],
			['Alice', 'alice@x.com', '+5511999'],
		]);

		expect(addContact.firstCall.args[0]).to.deep.include({
			name: 'Alice',
			emails: ['alice@x.com'],
			phones: ['+5511999'],
		});
	});

	it('should keep tokens containing internal spaces (e.g. formatted phone numbers)', async () => {
		await addParsedContacts.call({ addContact }, [
			['name', 'emails', 'phones'],
			['Carol', 'carol@x.com', '+55 11 9999 0000'],
		]);

		expect(addContact.firstCall.args[0]).to.deep.include({
			phones: ['+55 11 9999 0000'],
		});
	});

	it('should skip rows that have no name, emails or phones', async () => {
		const count = await addParsedContacts.call({ addContact }, [
			['name', 'emails', 'phones'],
			['', '', ''],
			['John', '', ''],
		]);

		expect(addContact.calledOnce).to.be.true;
		expect(addContact.firstCall.args[0]).to.deep.include({ name: 'John', emails: [], phones: [] });
		expect(count).to.equal(1);
	});

	it('should pass importIds, contactManager and custom fields through untouched', async () => {
		randomId.returns('row-id-1');

		await addParsedContacts.call({ addContact }, [
			['name', 'emails', 'phones', 'manager', 'crmId'],
			['Dan', 'dan@x.com', '+5511', 'manager-1', 'crm-42'],
		]);

		expect(addContact.firstCall.args[0]).to.deep.include({
			importIds: ['row-id-1'],
			contactManager: 'manager-1',
			customFields: { crmId: 'crm-42' },
		});
	});
});
