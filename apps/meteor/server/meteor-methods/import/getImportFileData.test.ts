import { after, before, beforeEach, describe, it, mock } from 'node:test';

import { expect } from 'chai';
import sinon from 'sinon';

const progressStep = {
	DOWNLOADING_FILE: 'importer_downloading_file',
	PREPARING_CHANNELS: 'importer_preparing_channels',
	PREPARING_MESSAGES: 'importer_preparing_messages',
	PREPARING_USERS: 'importer_preparing_users',
	PREPARING_CONTACTS: 'importer_preparing_contacts',
	PREPARING_STARTED: 'importer_preparing_started',
	USER_SELECTION: 'importer_user_selection',
	DONE: 'importer_done',
	CANCELLED: 'importer_import_cancelled',
	ERROR: 'importer_import_failed',
	UPLOADING: 'importer_uploading',
	FILE_LOADED: 'importer_file_loaded',
};

const ABSOLUTE_PATH = '/tmp/rocketchat-importer';

const stubs = {
	findLastImport: sinon.stub(),
	importersGet: sinon.stub(),
	prepareUsingLocalFile: sinon.stub(),
	buildSelection: sinon.stub(),
};

class MockImporter {
	progress: { step: string };

	importRecord: { file?: string; valid?: boolean };

	constructor(_info: unknown, operation: { file?: string; valid?: boolean; status: string }) {
		this.progress = { step: operation.status };
		this.importRecord = operation;
	}

	prepareUsingLocalFile = stubs.prepareUsingLocalFile;

	buildSelection = stubs.buildSelection;
}

let executeGetImportFileData: any;

describe('executeGetImportFileData', () => {
	before(async () => {
		mock.module('@rocket.chat/core-services', { exports: { ClientSafeError: Error } });
		mock.module('@rocket.chat/models', { exports: { Imports: { findLastImport: stubs.findLastImport } } });
		mock.module('../../lib/import', { exports: { Importers: { get: stubs.importersGet } } });
		mock.module('../../lib/import/startup/store', {
			exports: { RocketChatImportFileInstance: { absolutePath: ABSOLUTE_PATH } },
		});
		mock.module('../../../lib/importer/ImporterProgressStep', { exports: { ProgressStep: progressStep } });
		({ executeGetImportFileData } = await import('./getImportFileData'));
	});

	after(() => mock.restoreAll());

	beforeEach(() => {
		Object.values(stubs).forEach((stub) => stub.reset());
		stubs.importersGet.returns({ key: 'csv', name: 'CSV', importer: MockImporter });
		stubs.prepareUsingLocalFile.resolves();
		stubs.buildSelection.resolves({ name: 'CSV' });
	});

	const buildOperation = (overrides: Partial<{ file?: string; valid?: boolean; status: string }> = {}) => ({
		_id: 'operation-id',
		importerKey: 'csv',
		status: progressStep.FILE_LOADED,
		valid: true,
		...overrides,
	});

	it('throws an error when no import operation exists', async () => {
		stubs.findLastImport.resolves(undefined);

		await expect(executeGetImportFileData()).to.be.rejectedWith('error-operation-not-found');
		expect(stubs.prepareUsingLocalFile.called).to.be.false;
	});

	it('throws an error when the importer is not defined', async () => {
		stubs.findLastImport.resolves(buildOperation());
		stubs.importersGet.returns(undefined);

		await expect(executeGetImportFileData()).to.be.rejectedWith('error-importer-not-defined');
		expect(stubs.prepareUsingLocalFile.called).to.be.false;
	});

	it('returns a waiting object when the operation is in a waiting step and still valid', async () => {
		stubs.findLastImport.resolves(buildOperation({ status: progressStep.PREPARING_USERS, valid: true }));

		const result = await executeGetImportFileData();
		expect(result).to.deep.equal({ waiting: true });
		expect(stubs.prepareUsingLocalFile.called).to.be.false;
	});

	it('throws when the operation is in a waiting step but is invalid', async () => {
		stubs.findLastImport.resolves(buildOperation({ status: progressStep.PREPARING_USERS, valid: false }));

		await expect(executeGetImportFileData()).to.be.rejectedWith('error-import-operation-invalid');
		expect(stubs.prepareUsingLocalFile.called).to.be.false;
	});

	it('returns the importer selection immediately when the operation is in a ready step', async () => {
		stubs.findLastImport.resolves(buildOperation({ status: progressStep.USER_SELECTION }));
		stubs.buildSelection.resolves({ name: 'CSV', users: [] });

		const result = await executeGetImportFileData();
		expect(result).to.deep.equal({ name: 'CSV', users: [] });
		expect(stubs.prepareUsingLocalFile.called).to.be.false;
		expect(stubs.buildSelection.calledOnce).to.be.true;
	});

	it('reads a sanitized file name from inside the import directory on the happy path', async () => {
		const file = '20260101_user-id_users.csv';
		stubs.findLastImport.resolves(buildOperation({ status: progressStep.FILE_LOADED, file }));

		await executeGetImportFileData();

		expect(stubs.prepareUsingLocalFile.calledOnce).to.be.true;
		const resolvedPath = stubs.prepareUsingLocalFile.firstCall.args[0];
		// Path must be confined to the import directory (no traversal escape)
		expect(resolvedPath).to.equal(`${ABSOLUTE_PATH}/${file}`);
		expect(resolvedPath).to.not.contain('..');
	});

	it('rejects a poisoned record whose stored name contains path traversal segments', async () => {
		// This is the exploit scenario: a record persisted before the fix with a poisoned `file`
		const poisoned = '20260101_user-id_../../../../etc/passwd';
		stubs.findLastImport.resolves(buildOperation({ status: progressStep.UPLOADING, file: poisoned }));

		await expect(executeGetImportFileData()).to.be.rejectedWith('error-invalid-file-name');

		// The arbitrary file must never be read
		expect(stubs.prepareUsingLocalFile.called).to.be.false;
		expect(stubs.buildSelection.called).to.be.false;
	});

	it('rejects a poisoned record whose stored name is an absolute path', async () => {
		const poisoned = '/etc/passwd';
		stubs.findLastImport.resolves(buildOperation({ status: progressStep.UPLOADING, file: poisoned }));

		await expect(executeGetImportFileData()).to.be.rejectedWith('error-invalid-file-name');
		expect(stubs.prepareUsingLocalFile.called).to.be.false;
		expect(stubs.buildSelection.called).to.be.false;
	});

	it('rejects a poisoned record whose stored name contains backslash traversal segments', async () => {
		const poisoned = '..\\..\\windows\\win.ini';
		stubs.findLastImport.resolves(buildOperation({ status: progressStep.UPLOADING, file: poisoned }));

		await expect(executeGetImportFileData()).to.be.rejectedWith('error-invalid-file-name');
		expect(stubs.prepareUsingLocalFile.called).to.be.false;
	});

	it('does not attempt to read a file when the record has no file name set', async () => {
		stubs.findLastImport.resolves(buildOperation({ status: progressStep.FILE_LOADED, file: undefined }));

		await executeGetImportFileData();
		expect(stubs.prepareUsingLocalFile.called).to.be.false;
		expect(stubs.buildSelection.calledOnce).to.be.true;
	});
});
