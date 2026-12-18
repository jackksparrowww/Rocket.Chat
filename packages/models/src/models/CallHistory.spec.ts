// `BaseRaw` participates in a circular import that leaves it uninitialized when this module is loaded
// directly by jest. Only its constructor matters here, so it is stubbed out.
jest.mock('./BaseRaw', () => ({
	BaseRaw: class {
		constructor(
			public db: unknown,
			public name?: string,
		) {}
	},
}));

// oxlint-disable-next-line import-x/first -- must be registered before the module under test is loaded
import { CallHistoryRaw } from './CallHistory';

/**
 * These assert the *shape* of the update sent to Mongo rather than its effect. The bug lives at that level:
 * an absent name used to be skipped (so a cleared display name could never be removed), and the call site
 * used to pass the literal string `'undefined'` (truthy, so it was written as real data).
 */
const setupModel = () => {
	const updateMany = jest.fn().mockResolvedValue({});
	const model = new CallHistoryRaw({ collection: () => ({}) } as never);
	Object.defineProperty(model, 'updateMany', { value: updateMany });

	return { model, updateMany };
};

describe('CallHistoryRaw.updateUserReferences', () => {
	it('should target every entry for the contact', async () => {
		const { model, updateMany } = setupModel();

		await model.updateUserReferences('user-1', 'user.one', 'User One');

		const [query] = updateMany.mock.calls[0];
		expect(query).toEqual({ contactId: 'user-1' });
	});

	it('should set both contactUsername and contactName when both are provided', async () => {
		const { model, updateMany } = setupModel();

		await model.updateUserReferences('user-1', 'user.one', 'User One');

		const [, update] = updateMany.mock.calls[0];
		expect(update.$set).toEqual({ contactUsername: 'user.one', contactName: 'User One' });
		expect(update).not.toHaveProperty('$unset');
	});

	it('should set contactUsername even when no name is provided (a username-only change must not touch the name)', async () => {
		const { model, updateMany } = setupModel();

		await model.updateUserReferences('user-1', 'user.one');

		const [, update] = updateMany.mock.calls[0];
		expect(update.$set).toEqual({ contactUsername: 'user.one' });
		expect(update.$set).not.toHaveProperty('contactName');
		expect(update).not.toHaveProperty('$unset');
	});

	// An absent name means "no change": the call site forwards the previous name, and the model must not
	// overwrite (or clear) the denormalized copy in that case.
	it('should treat an undefined name as "no change" and leave contactName alone', async () => {
		const { model, updateMany } = setupModel();

		await model.updateUserReferences('user-1', 'user.one', undefined);

		const [, update] = updateMany.mock.calls[0];
		expect(update.$set).toEqual({ contactUsername: 'user.one' });
		expect(update.$set).not.toHaveProperty('contactName');
		expect(update).not.toHaveProperty('$unset');
	});

	// Clearing the display name is a supported operation (`setRealName` `$unset`s `Users.name`); the
	// denormalized copy has to follow, or the former name stays on display and searchable forever.
	it('should $unset contactName when the name is cleared to an empty string', async () => {
		const { model, updateMany } = setupModel();

		await model.updateUserReferences('user-1', 'user.one', '');

		const [, update] = updateMany.mock.calls[0];
		expect(update.$set).toEqual({ contactUsername: 'user.one' });
		expect(update.$set).not.toHaveProperty('contactName');
		expect(update.$unset).toEqual({ contactName: '' });
	});

	// A cleared name combined with a username change still clears the name; the two updates are independent.
	it('should $unset contactName even when the username is also being set', async () => {
		const { model, updateMany } = setupModel();

		await model.updateUserReferences('user-1', 'user.two', '');

		const [, update] = updateMany.mock.calls[0];
		expect(update.$set).toEqual({ contactUsername: 'user.two' });
		expect(update.$unset).toEqual({ contactName: '' });
	});
});
