import assert from 'node:assert';
import { describe, it } from 'node:test';

import { isUploadImportFileParamsPOST } from './UploadImportFileParamsPOST';

describe('UploadImportFileParamsPOST (definition/rest/v1)', () => {
	describe('isUploadImportFileParamsPOST', () => {
		it('should be a function', () => {
			assert.equal(typeof isUploadImportFileParamsPOST, 'function');
		});

		it('should return false when provided anything that is not a plain object', () => {
			assert.equal(isUploadImportFileParamsPOST(undefined), false);
			assert.equal(isUploadImportFileParamsPOST(null), false);
			assert.equal(isUploadImportFileParamsPOST(''), false);
			assert.equal(isUploadImportFileParamsPOST(123), false);
			assert.equal(isUploadImportFileParamsPOST([]), false);
			assert.equal(isUploadImportFileParamsPOST(new Date()), false);
			assert.equal(isUploadImportFileParamsPOST(new Error()), false);
		});

		it('should return false when any required property is missing', () => {
			assert.equal(isUploadImportFileParamsPOST({}), false);
			assert.equal(isUploadImportFileParamsPOST({ contentType: 'text/csv', fileName: 'users.csv', importerKey: 'csv' }), false);
			assert.equal(isUploadImportFileParamsPOST({ binaryContent: 'aGVsbG8=', fileName: 'users.csv', importerKey: 'csv' }), false);
			assert.equal(isUploadImportFileParamsPOST({ binaryContent: 'aGVsbG8=', contentType: 'text/csv', importerKey: 'csv' }), false);
			assert.equal(isUploadImportFileParamsPOST({ binaryContent: 'aGVsbG8=', contentType: 'text/csv', fileName: 'users.csv' }), false);
		});

		it('should return false when extra properties are provided', () => {
			assert.equal(
				isUploadImportFileParamsPOST({
					binaryContent: 'aGVsbG8=',
					contentType: 'text/csv',
					fileName: 'users.csv',
					importerKey: 'csv',
					extra: 'oops',
				}),
				false,
			);
		});

		it('should accept a valid upload payload with a safe file name', () => {
			assert.equal(
				isUploadImportFileParamsPOST({
					binaryContent: 'aGVsbG8=',
					contentType: 'text/csv',
					fileName: 'users.csv',
					importerKey: 'csv',
				}),
				true,
			);
		});

		it('should accept file names containing only the allowed character class [a-zA-Z0-9._-]', () => {
			assert.equal(
				isUploadImportFileParamsPOST({
					binaryContent: 'aGVsbG8=',
					contentType: 'text/csv',
					fileName: 'Team_Export-2026.01.01.zip',
					importerKey: 'csv',
				}),
				true,
			);
		});

		it('should reject an empty file name', () => {
			assert.equal(
				isUploadImportFileParamsPOST({
					binaryContent: 'aGVsbG8=',
					contentType: 'text/csv',
					fileName: '',
					importerKey: 'csv',
				}),
				false,
			);
		});

		it('should reject file names longer than 255 characters', () => {
			assert.equal(
				isUploadImportFileParamsPOST({
					binaryContent: 'aGVsbG8=',
					contentType: 'text/csv',
					fileName: `${'a'.repeat(256)}.csv`,
					importerKey: 'csv',
				}),
				false,
			);
			assert.equal(
				isUploadImportFileParamsPOST({
					binaryContent: 'aGVsbG8=',
					contentType: 'text/csv',
					fileName: `${'a'.repeat(255)}`,
					importerKey: 'csv',
				}),
				true,
			);
		});

		it('should reject file names containing path separators (path traversal payloads)', () => {
			assert.equal(
				isUploadImportFileParamsPOST({
					binaryContent: 'aGVsbG8=',
					contentType: 'text/csv',
					fileName: '../../../etc/passwd',
					importerKey: 'csv',
				}),
				false,
			);
			assert.equal(
				isUploadImportFileParamsPOST({
					binaryContent: 'aGVsbG8=',
					contentType: 'text/csv',
					fileName: '..\\..\\windows\\win.ini',
					importerKey: 'csv',
				}),
				false,
			);
			assert.equal(
				isUploadImportFileParamsPOST({
					binaryContent: 'aGVsbG8=',
					contentType: 'text/csv',
					fileName: '/etc/passwd',
					importerKey: 'csv',
				}),
				false,
			);
			assert.equal(
				isUploadImportFileParamsPOST({
					binaryContent: 'aGVsbG8=',
					contentType: 'text/csv',
					fileName: 'subdir/users.csv',
					importerKey: 'csv',
				}),
				false,
			);
		});

		it('should reject file names containing characters outside the allowed class', () => {
			const invalidNames = [
				'users file.csv', // space
				'café.csv', // unicode
				'users(1).csv', // parentheses
				'users&admins.csv', // ampersand
				'users;admins.csv', // semicolon
				'file?.csv', // question mark
			];
			for (const fileName of invalidNames) {
				assert.equal(
					isUploadImportFileParamsPOST({
						binaryContent: 'aGVsbG8=',
						contentType: 'text/csv',
						fileName,
						importerKey: 'csv',
					}),
					false,
					`expected ${JSON.stringify(fileName)} to be rejected`,
				);
			}
		});
	});
});
