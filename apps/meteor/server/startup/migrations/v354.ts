import { LivechatPriority } from '@rocket.chat/models';

import { addMigration } from '../../lib/migrations';

addMigration({
	version: 354,
	name: 'Deduplicate livechat priorities by i18n and create the unique i18n index',
	async up() {
		// `i18n` is the stable identifier of a priority. Pre-fix `createDefaultPriorities()` raced across
		// concurrently-booting instances (non-atomic count-then-insert), and nothing in the schema
		// prevented duplicate default documents (the only unique index was a partial index on `name`,
		// which never applied to the nameless defaults). The fixed seeding upserts on `i18n` and
		// `LivechatPriorityRaw.modelIndexes()` declares a unique index on `i18n`, but that index cannot
		// build while duplicates exist. This migration removes them so the index can be (re)created.
		const duplicateGroups = await LivechatPriority.aggregate<{ docs: string[] }>([
			{ $match: { i18n: { $exists: true } } },
			{ $sort: { _updatedAt: -1, _id: 1 } },
			{ $group: { _id: '$i18n', docs: { $push: '$_id' } } },
			{ $match: { $expr: { $gt: [{ $size: '$docs' }, 1] } } },
		]).toArray();

		for (const { docs } of duplicateGroups) {
			if (docs.length <= 1) continue;
			// `docs` is sorted by `_updatedAt: -1, _id: 1`, so the first is the most recently updated
			// (an admin's edit if any) with the lowest `_id` as a deterministic tie-breaker. Keep it,
			// delete the rest.
			const [, ...toDelete] = docs;
			await LivechatPriority.deleteMany({ _id: { $in: toDelete } });
		}

		// Build the unique index immediately so the index exists before the next boot's
		// `BaseRaw.createIndexes` runs. Idempotent if the index already exists (e.g., a fresh
		// deployment where `modelIndexes()` built it at startup). The warn-on-failure swallow in
		// `BaseRaw.createIndexes` would otherwise defer the build to the next boot.
		try {
			await LivechatPriority.createIndex({ i18n: 1 }, { unique: true });
		} catch (error) {
			console.warn(`[migration v354] could not create the unique index on livechat_priority.i18n: ${(error as Error).message}`);
		}
	},
});
