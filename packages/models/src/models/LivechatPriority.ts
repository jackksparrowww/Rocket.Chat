import type { ILivechatPriority } from '@rocket.chat/core-typings';
import type { ILivechatPriorityModel } from '@rocket.chat/model-typings';
import { escapeRegExp } from '@rocket.chat/tools';
import { ObjectId, type Db, type UpdateFilter, type WithId, type IndexDescription, type FindCursor } from 'mongodb';

import { BaseRaw } from './BaseRaw';

// TODO need to define type for LivechatPriority object
export class LivechatPriorityRaw extends BaseRaw<ILivechatPriority> implements ILivechatPriorityModel {
	constructor(db: Db) {
		super(db, 'livechat_priority');
	}

	protected override modelIndexes(): IndexDescription[] {
		return [
			{
				key: {
					name: 1,
				},
				unique: true,
				partialFilterExpression: {
					$and: [{ name: { $exists: true } }, { name: { $gt: '' } }],
				},
			},
			// `i18n` is the stable identifier of a default priority, so the seed upsert keyed on it
			// must never produce duplicates. The unique index closes the residual race where two
			// concurrent `updateOne({ i18n }, { upsert: true })` operations both see no match and both
			// insert: MongoDB converts the loser's failed insert into an update on the winner's doc.
			// Tolerant of pre-existing duplicates: `BaseRaw.createIndexes` swallows build failures, and
			// the v354 migration deduplicates existing collections before recreating this index.
			{
				key: {
					i18n: 1,
				},
				unique: true,
			},
		];
	}

	/**
	 * Idempotently seeds the default priorities. Each default is upserted on its stable `i18n`
	 * identifier with `$setOnInsert`, so concurrent callers (multiple server instances booting
	 * against the same database, or repeated license re-validations) cannot create duplicates:
	 * the first caller inserts, any concurrent caller's insert hits the unique `i18n` index and is
	 * converted into a no-op update on the already-inserted document. Admin customizations
	 * (`name`, `dirty`) are never clobbered because `$setOnInsert` only writes on the insert path.
	 */
	async upsertDefaults(defaults: Omit<ILivechatPriority, '_id' | '_updatedAt'>[]): Promise<void> {
		const now = new Date();

		await this.bulkWrite(
			defaults.map((priority) => ({
				updateOne: {
					filter: { i18n: priority.i18n },
					update: { $setOnInsert: { ...priority, _id: new ObjectId().toHexString(), _updatedAt: now } },
					upsert: true,
				},
			})),
			{ ordered: false },
		);
	}

	findOneByIdOrName(_idOrName: string, options = {}): Promise<ILivechatPriority | null> {
		const query = {
			$or: [
				{
					_id: _idOrName,
				},
				{
					name: _idOrName,
				},
			],
		};

		return this.findOne(query, options);
	}

	findOneNameUsingRegex(_idOrName: string, options = {}): Promise<ILivechatPriority | null> {
		const query = {
			name: new RegExp(`^${escapeRegExp(_idOrName.trim())}$`, 'i'),
		};

		return this.findOne(query, options);
	}

	findByDirty(): FindCursor<Pick<ILivechatPriority, '_id'>> {
		return this.find({ dirty: true }, { projection: { _id: 1 } });
	}

	async canResetPriorities(): Promise<boolean> {
		return Boolean(await this.findOne({ dirty: true }, { projection: { _id: 1 } }));
	}

	async resetPriorities(ids: ILivechatPriority['_id'][]): Promise<void> {
		await this.updateMany({ _id: { $in: ids } }, [{ $set: { dirty: false } }, { $unset: 'name' }]);
	}

	async updatePriority(_id: string, reset: boolean, name?: string): Promise<null | WithId<ILivechatPriority>> {
		const query = {
			_id,
		};

		const update: Pick<UpdateFilter<ILivechatPriority>, '$set' | '$unset'> = {
			...((reset && {
				$set: { dirty: false },
				$unset: { name: 1 },
			}) || {
				// Trim value before inserting
				$set: { name: name?.trim(), dirty: true },
			}),
		};

		return this.findOneAndUpdate(query, update, {
			returnDocument: 'after',
		});
	}
}
