import type { ILivechatPriority } from '@rocket.chat/core-typings';
import { LivechatPriorityWeight } from '@rocket.chat/core-typings';
import type { Db } from 'mongodb';

import { LivechatPriorityRaw } from './LivechatPriority';

// `LivechatPriority` imports `..`, whose barrel pulls in every model and cycles back here.
jest.mock('..', () => ({
	getCollectionName: (name: string) => name,
	UpdaterImpl: class {},
}));

const bulkWrite = jest.fn();
const createIndexes = jest.fn().mockResolvedValue(undefined);
const db = { collection: () => ({ createIndexes, bulkWrite }) } as unknown as Db;

const defaults: Omit<ILivechatPriority, '_id' | '_updatedAt'>[] = [
	{ i18n: 'Lowest', sortItem: LivechatPriorityWeight.LOWEST, dirty: false },
	{ i18n: 'Low', sortItem: LivechatPriorityWeight.LOW, dirty: false },
	{ i18n: 'Medium', sortItem: LivechatPriorityWeight.MEDIUM, dirty: false },
	{ i18n: 'High', sortItem: LivechatPriorityWeight.HIGH, dirty: false },
	{ i18n: 'Highest', sortItem: LivechatPriorityWeight.HIGHEST, dirty: false },
];

const modelIndexes = (): ReturnType<LivechatPriorityRaw['modelIndexes']> =>
	(new LivechatPriorityRaw(db) as unknown as { modelIndexes: () => ReturnType<LivechatPriorityRaw['modelIndexes']> }).modelIndexes();

describe('LivechatPriorityRaw.upsertDefaults', () => {
	beforeEach(() => {
		bulkWrite.mockReset().mockResolvedValue({ acknowledged: true, insertedCount: 0, matchedCount: 5, modifiedCount: 0 });
	});

	it('issues a single bulkWrite with one upsert per default keyed on its i18n', async () => {
		await new LivechatPriorityRaw(db).upsertDefaults(defaults);

		expect(bulkWrite).toHaveBeenCalledTimes(1);
		const [operations, options] = bulkWrite.mock.calls[0] as [
			Array<{ updateOne: { filter: { i18n: string }; update: any; upsert: boolean } }>,
			{ ordered: boolean },
		];
		expect(operations).toHaveLength(5);
		expect(options).toEqual({ ordered: false });
		expect(operations.map((op) => op.updateOne.filter)).toEqual([
			{ i18n: 'Lowest' },
			{ i18n: 'Low' },
			{ i18n: 'Medium' },
			{ i18n: 'High' },
			{ i18n: 'Highest' },
		]);
		expect(operations.every((op) => op.updateOne.upsert === true)).toBe(true);
	});

	it('uses $setOnInsert so an existing customized priority is never clobbered', async () => {
		await new LivechatPriorityRaw(db).upsertDefaults(defaults);

		const [operations] = bulkWrite.mock.calls[0] as Array<{ updateOne: { update: any } }>;
		for (const op of operations) {
			expect(Object.keys(op.updateOne.update)).toEqual(['$setOnInsert']);
			expect(op.updateOne.update.$setOnInsert).not.toHaveProperty('$set');
		}
	});

	it('stamps a generated _id and _updatedAt only on the insert path', async () => {
		await new LivechatPriorityRaw(db).upsertDefaults(defaults);

		const [operations] = bulkWrite.mock.calls[0] as Array<{ updateOne: { update: { $setOnInsert: any } } }>;
		const seenIds = new Set<string>();
		const now = Date.now();
		for (const [i, op] of operations.entries()) {
			const { $setOnInsert } = op.updateOne.update;
			expect($setOnInsert.i18n).toBe(defaults[i].i18n);
			expect($setOnInsert.sortItem).toBe(defaults[i].sortItem);
			expect($setOnInsert.dirty).toBe(false);
			expect(typeof $setOnInsert._id).toBe('string');
			expect($setOnInsert._id).toHaveLength(24);
			expect(seenIds.has($setOnInsert._id)).toBe(false);
			seenIds.add($setOnInsert._id);
			expect($setOnInsert._updatedAt).toBeInstanceOf(Date);
			expect(Math.abs(($setOnInsert._updatedAt as Date).getTime() - now)).toBeLessThan(1000);
		}
	});

	it('still issues a single empty bulkWrite for an empty defaults list', async () => {
		await new LivechatPriorityRaw(db).upsertDefaults([]);

		expect(bulkWrite).toHaveBeenCalledTimes(1);
		const [operations, options] = bulkWrite.mock.calls[0] as [unknown[], { ordered: boolean }];
		expect(operations).toEqual([]);
		expect(options).toEqual({ ordered: false });
	});
});

describe('LivechatPriorityRaw.modelIndexes', () => {
	it('declares a unique, non-partial index on i18n so concurrent upserts cannot race into duplicates', () => {
		const indexes = modelIndexes();
		const i18nIndex = indexes.find((index) => 'i18n' in index.key);
		expect(i18nIndex).toBeDefined();
		expect(i18nIndex?.unique).toBe(true);
		expect(i18nIndex?.partialFilterExpression).toBeUndefined();
	});

	it('keeps the existing unique partial index on name', () => {
		const indexes = modelIndexes();
		const nameIndex = indexes.find((index) => 'name' in index.key);
		expect(nameIndex).toBeDefined();
		expect(nameIndex?.unique).toBe(true);
		expect(nameIndex?.partialFilterExpression).toEqual({ $and: [{ name: { $exists: true } }, { name: { $gt: '' } }] });
	});
});
