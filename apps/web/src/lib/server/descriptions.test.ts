// SPDX-License-Identifier: GPL-3.0-or-later
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { strToU8, zipSync } from 'fflate';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { MAX_DESCRIPTION } from '#lib/rules/descriptions.ts';
import * as schema from './db/schema.ts';
import { createTestDb, type TestDb } from './db/test-db.ts';
import {
	DescriptionError,
	descriptionsOf,
	getDescription,
	MAX_SAVES_A_DAY,
	saveDescription
} from './descriptions.ts';
import { importPackUpload } from './rules/packs.ts';
import { createRuleset } from './rules/rulesets.ts';
import { PackStorage } from './rules/storage.ts';

let t: TestDb;
const alice = { id: 'alice', role: 'user' };
const bob = { id: 'bob', role: 'user' };
const pump = {
	file: 'bioware.xml',
	id: 'B04871A1-6b7b-4a78-89fc-af8ec69bdd3d',
	name: 'Adrenaline Pump'
};

let dir: string;
let storage: PackStorage;
const data = (list: string, item: string, name: string) =>
	strToU8(
		`<chummer><${list}><${item}><id>${pump.id}</id><name>${name}</name></${item}></${list}></chummer>`
	);

beforeAll(async () => {
	t = await createTestDb();
	dir = mkdtempSync(join(tmpdir(), 'chummer-descriptions-'));
	storage = new PackStorage(dir);
	for (const u of [alice, bob])
		await t.db.insert(schema.user).values({
			id: u.id,
			name: u.id,
			username: u.id,
			email: `${u.id}@users.invalid`,
			role: u.role
		});
	const { added } = await importPackUpload(t.db, storage, {
		bytes: zipSync({
			'data/books.xml': strToU8('<chummer><books /></chummer>'),
			'data/skills.xml': strToU8('<chummer><skills /></chummer>'),
			'data/metatypes.xml': strToU8('<chummer><metatypes /></chummer>'),
			'data/bioware.xml': data('biowares', 'bioware', pump.name),
			'data/qualities.xml': data('qualities', 'quality', 'Lucky')
		}),
		fileName: 'data.zip',
		uploadedBy: null
	});
	// The first one does not compile, which keeps nobody from describing what is in the other.
	for (const customPackIds of [['gone'], []])
		await createRuleset(t.db, { name: 'Core', basePackId: added[0].id }).then(({ id }) =>
			t.db.update(schema.rulesets).set({ customPackIds }).where(eq(schema.rulesets.id, id))
		);
});
afterAll(async () => {
	await t.cleanup();
	rmSync(dir, { recursive: true, force: true });
});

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
	expect(
		await saveDescription(t.db, storage, alice, { ...pump, text: '  A burst. ', version: 0 })
	).toEqual({
		text: 'A burst.',
		version: 1,
		by: 'alice'
	});
	// Bob had the page open from before: his text is refused, and he is shown Alice's.
	const conflict = await refused(
		saveDescription(t.db, storage, bob, { ...pump, text: 'Mine', version: 0 })
	);
	expect(conflict.status).toBe(409);
	expect(conflict.current).toMatchObject({ text: 'A burst.', version: 1 });
	expect(await saveDescription(t.db, storage, bob, { ...pump, text: 'Mine', version: 1 })).toEqual({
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
	expect(
		await saveDescription(t.db, storage, alice, { ...pump, text: ' ', version: 2 })
	).toBeNull();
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
		saveDescription(t.db, storage, alice, { ...input, text: 'One' }),
		saveDescription(t.db, storage, bob, { ...input, text: 'Two' })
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
		expect((await refused(saveDescription(t.db, storage, alice, { ...good, ...bad }))).status).toBe(
			400
		);
	// Removing what is not there changes nothing.
	expect(await saveDescription(t.db, storage, alice, { ...good, text: '' })).toBeNull();
});

it('describes only records that a ruleset has, by their own name', async () => {
	const text = 'x';
	const nothing = { ...pump, id: 'ffffffff-0000-0000-0000-000000000000', text, version: 0 };
	expect((await refused(saveDescription(t.db, storage, alice, nothing))).message).toMatch(
		/No ruleset/
	);
	const odd = { ...nothing, file: 'made-up.xml', id: pump.id };
	expect((await refused(saveDescription(t.db, storage, alice, odd))).message).toMatch(/No ruleset/);
	await saveDescription(t.db, storage, alice, { ...pump, name: 'Made up', text, version: 0 });
	const [row] = await t.db
		.select()
		.from(schema.recordDescriptions)
		.where(eq(schema.recordDescriptions.file, pump.file));
	expect(row.name).toBe('Adrenaline Pump');

	// Once described it can still be changed when no ruleset has it any more.
	await t.db.delete(schema.rulesets);
	expect(
		await saveDescription(t.db, storage, bob, { ...pump, text: 'y', version: 1 })
	).toMatchObject({ text: 'y' });
});

it('limits what one person saves in a day, but not admins', async () => {
	await t.db.insert(schema.auditLog).values(
		Array.from({ length: MAX_SAVES_A_DAY }, () => ({
			actorId: 'alice',
			action: 'description.save'
		}))
	);
	const change = { ...pump, text: 'z', version: 2 };
	expect((await refused(saveDescription(t.db, storage, alice, change))).message).toMatch(
		/200 descriptions a day/
	);
	expect(await saveDescription(t.db, storage, { ...alice, role: 'admin' }, change)).toMatchObject({
		text: 'z'
	});
	expect(await saveDescription(t.db, storage, bob, { ...change, version: 3 })).toMatchObject({
		version: 4
	});
});
