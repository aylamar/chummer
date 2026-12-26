// SPDX-License-Identifier: GPL-3.0-or-later
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { MAX_DESCRIPTION } from '#lib/rules/descriptions.ts';
import * as schema from './db/schema.ts';
import { createTestDb, type TestDb } from './db/test-db.ts';
import {
	DescriptionError,
	descriptionsOf,
	getDescription,
	saveDescription
} from './descriptions.ts';

let t: TestDb;
const alice = { id: 'alice', role: 'user' };
const bob = { id: 'bob', role: 'user' };
const pump = {
	file: 'bioware.xml',
	id: 'B04871A1-6b7b-4a78-89fc-af8ec69bdd3d',
	name: 'Adrenaline Pump'
};

beforeAll(async () => {
	t = await createTestDb();
	for (const u of [alice, bob])
		await t.db.insert(schema.user).values({
			id: u.id,
			name: u.id,
			username: u.id,
			email: `${u.id}@users.invalid`,
			role: u.role
		});
});
afterAll(() => t.cleanup());

const refused = async (p: Promise<unknown>): Promise<DescriptionError> => {
	const e = await p.then(
		() => undefined,
		(err: unknown) => err
	);
	expect(e).toBeInstanceOf(DescriptionError);
	return e as DescriptionError;
};

it('shares one description of a record between everyone, without losing edits', async () => {
	expect(await getDescription(t.db, pump)).toBeNull();
	expect(await saveDescription(t.db, alice, { ...pump, text: '  A burst. ', version: 0 })).toEqual({
		text: 'A burst.',
		version: 1,
		by: 'alice'
	});
	// Bob had the page open from before: his text is refused, and he is shown Alice's.
	const conflict = await refused(saveDescription(t.db, bob, { ...pump, text: 'Mine', version: 0 }));
	expect(conflict.status).toBe(409);
	expect(conflict.current).toMatchObject({ text: 'A burst.', version: 1 });
	expect(await saveDescription(t.db, bob, { ...pump, text: 'Mine', version: 1 })).toEqual({
		text: 'Mine',
		version: 2,
		by: 'bob'
	});

	// The same id in another file is another record.
	const other = { file: 'gear.xml', id: pump.id };
	const found = await descriptionsOf(t.db, [pump, other]);
	expect(Object.keys(found)).toEqual([`bioware.xml|${pump.id.toLowerCase()}`]);
	expect(await descriptionsOf(t.db, [])).toEqual({});

	// Empty text removes it, and the audit log keeps what was there.
	expect(await saveDescription(t.db, alice, { ...pump, text: ' ', version: 2 })).toBeNull();
	expect(await getDescription(t.db, pump)).toBeNull();
	const log = await t.db
		.select()
		.from(schema.auditLog)
		.where(eq(schema.auditLog.action, 'description.remove'));
	expect(log.map((l) => l.details)).toEqual([{ name: 'Adrenaline Pump', previous: 'Mine' }]);
});

it('lets only one of two first descriptions through', async () => {
	const input = { ...pump, file: 'qualities.xml', version: 0 };
	const results = await Promise.allSettled([
		saveDescription(t.db, alice, { ...input, text: 'One' }),
		saveDescription(t.db, bob, { ...input, text: 'Two' })
	]);
	expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
});

it('refuses bad input', async () => {
	const good = { ...pump, text: 'x', version: 0 };
	for (const bad of [
		{ file: '../etc/passwd' },
		{ id: "x' or 1=1" },
		{ name: '' },
		{ text: 5 },
		{ text: 'x'.repeat(MAX_DESCRIPTION + 1) },
		{ version: undefined }
	])
		expect((await refused(saveDescription(t.db, alice, { ...good, ...bad }))).status).toBe(400);
	// Removing what is not there changes nothing.
	expect(await saveDescription(t.db, alice, { ...good, text: '' })).toBeNull();
});
