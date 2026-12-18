import { PassThrough, Writable } from 'node:stream';
import { after, before, beforeEach, describe, it, mock } from 'node:test';

import { expect } from 'chai';
import sinon from 'sinon';

const progressStep = {
	UPLOADING: 'importer_uploading',
	FILE_LOADED: 'importer_file_loaded',
};

// Mirrors @rocket.chat/core-services/ClientSafeError: an Error whose message embeds the `error` code.
class MockClientSafeError extends Error {
	isClientSafe = true;

	errorType = 'Meteor.Error';

	constructor(
		public error: string | number,
		public reason?: string,
		public details?: any,
	) {
		super(`${reason ? `${reason} ` : ''}[${String(error)}]`);
	}
}

// The real FileSystem store re-emits `end` after the underlying fs.WriteStream
// closes (see apps/meteor/server/lib/media/file/file.server.ts). Mock the same
// behavior so the source's `writeStream.on('end', ...)` listener resolves.
const createMockWriteStream = (): Writable => {
	const ws = new Writable({
		write(_chunk, _encoding, callback) {
			callback();
		},
	});
	ws.on('finish', () => ws.emit('end'));
	return ws;
};

const stubs = {
	newOperation: sinon.stub(),
	importersGet: sinon.stub(),
	createWriteStream: sinon.stub(),
	bufferToStream: sinon.stub(),
	startFileUpload: sinon.stub(),
	updateProgress: sinon.stub(),
};

class MockImporter {
	startFileUpload = stubs.startFileUpload;

	updateProgress = stubs.updateProgress;
}

let executeUploadImportFile: any;

describe('executeUploadImportFile', () => {
	before(async () => {
		mock.module('@rocket.chat/core-services', {
			exports: { Import: { newOperation: stubs.newOperation }, ClientSafeError: MockClientSafeError },
		});
		mock.module('../../lib/import', { exports: { Importers: { get: stubs.importersGet } } });
		mock.module('../../lib/import/startup/store', {
			exports: { RocketChatImportFileInstance: { createWriteStream: stubs.createWriteStream } },
		});
		mock.module('../../lib/media/file', { exports: { RocketChatFile: { bufferToStream: stubs.bufferToStream } } });
		mock.module('../../../lib/importer/ImporterProgressStep', { exports: { ProgressStep: progressStep } });
		({ executeUploadImportFile } = await import('./uploadImportFile'));
	});

	after(() => mock.restoreAll());

	let writeStream: Writable;
	let readStream: PassThrough;

	beforeEach(() => {
		Object.values(stubs).forEach((stub) => stub.reset());

		writeStream = createMockWriteStream();
		readStream = new PassThrough();
		// End the read stream right away so piping into the writable completes immediately
		readStream.end();
		stubs.newOperation.resolves({ _id: 'operation-id' });
		stubs.importersGet.returns({ key: 'csv', name: 'CSV', importer: MockImporter });
		stubs.createWriteStream.returns(writeStream);
		stubs.bufferToStream.returns(readStream);
		stubs.startFileUpload.resolves();
		stubs.updateProgress.resolves();
	});

	it('persists a sanitized, prefixed file name and writes the file on the happy path', async () => {
		await executeUploadImportFile('user-id', 'aGVsbG8=', 'text/csv', 'users.csv', 'csv');

		// startFileUpload must be called exactly once, with the date_userId_ prefix and the raw (safe) name
		expect(stubs.startFileUpload.calledOnce).to.be.true;
		const persistedName = stubs.startFileUpload.firstCall.args[0];
		expect(persistedName).to.match(/^\d+_user-id_users\.csv$/);
		// The write stream is created with the same name that was persisted
		expect(stubs.createWriteStream.calledOnceWithExactly(persistedName)).to.be.true;
		expect(stubs.bufferToStream.calledOnce).to.be.true;
		expect(stubs.updateProgress.calledWith(progressStep.FILE_LOADED)).to.be.true;
	});

	it('throws and never persists when fileName contains path traversal segments', async () => {
		await expect(executeUploadImportFile('user-id', 'aGVsbG8=', 'text/csv', '../../../../etc/passwd', 'csv')).to.be.rejectedWith(
			'error-invalid-file-name',
		);

		// No poisoned record: startFileUpload (which writes the `file` field) must not be called
		expect(stubs.startFileUpload.called).to.be.false;
		expect(stubs.createWriteStream.called).to.be.false;
		expect(stubs.bufferToStream.called).to.be.false;
		expect(stubs.updateProgress.called).to.be.false;
	});

	it('throws and never persists when fileName contains windows-style traversal segments', async () => {
		await expect(executeUploadImportFile('user-id', 'aGVsbG8=', 'text/csv', '..\\..\\windows\\win.ini', 'csv')).to.be.rejectedWith(
			'error-invalid-file-name',
		);

		expect(stubs.startFileUpload.called).to.be.false;
		expect(stubs.createWriteStream.called).to.be.false;
		expect(stubs.updateProgress.called).to.be.false;
	});

	it('throws and never persists when fileName starts with a leading dot sequence', async () => {
		await expect(executeUploadImportFile('user-id', 'aGVsbG8=', 'text/csv', '..secret', 'csv')).to.be.rejectedWith(
			'error-invalid-file-name',
		);

		expect(stubs.startFileUpload.called).to.be.false;
		expect(stubs.createWriteStream.called).to.be.false;
		expect(stubs.updateProgress.called).to.be.false;
	});

	it('throws and never persists when fileName contains characters outside the allowed class', async () => {
		// The prefix fusion problem: even though the body param has no separator, spaces disqualify it
		await expect(executeUploadImportFile('user-id', 'aGVsbG8=', 'text/csv', 'my file.csv', 'csv')).to.be.rejectedWith(
			'error-invalid-characters-in-file-name',
		);

		expect(stubs.startFileUpload.called).to.be.false;
		expect(stubs.createWriteStream.called).to.be.false;
		expect(stubs.updateProgress.called).to.be.false;
	});

	it('throws and never persists when fileName contains a path separator', async () => {
		// Defense-in-depth from sanitizeFileName: even if the API boundary schema were weakened,
		// the boundary that writes to the imports collection rejects path-bearing names.
		await expect(executeUploadImportFile('user-id', 'aGVsbG8=', 'text/csv', 'subdir/users.csv', 'csv')).to.be.rejectedWith(
			'error-invalid-file-name',
		);

		expect(stubs.startFileUpload.called).to.be.false;
		expect(stubs.createWriteStream.called).to.be.false;
	});

	it('throws a ClientSafeError when the importer is not defined', async () => {
		stubs.importersGet.returns(undefined);

		await expect(executeUploadImportFile('user-id', 'aGVsbG8=', 'text/csv', 'users.csv', 'unknown')).to.be.rejectedWith(
			'error-importer-not-defined',
		);

		// Nothing is persisted
		expect(stubs.newOperation.called).to.be.false;
		expect(stubs.startFileUpload.called).to.be.false;
		expect(stubs.createWriteStream.called).to.be.false;
	});
});
