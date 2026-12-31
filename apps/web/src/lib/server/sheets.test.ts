// SPDX-License-Identifier: GPL-3.0-or-later
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { strFromU8, strToU8, zipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Improvement, Sheet } from '@chummer/engine';
import { getCharacter, importCharacters } from './characters.ts';
import * as schema from './db/schema.ts';
import { createTestDb, type TestDb } from './db/test-db.ts';
import { importPackUpload } from './rules/packs.ts';
import { createRuleset } from './rules/rulesets.ts';
import { PackStorage } from './rules/storage.ts';
import {
	createShare,
	getSharedCharacter,
	redactSharedInfo,
	redactSharedSheet,
	listShares,
	revokeShare,
	setDamage,
	sheetFor
} from './sheets.ts';

const tinyBase = {
	'data/books.xml':
		'<chummer><books><book><id>b1</id><name>Core</name><code>SR5</code></book></books></chummer>',
	'data/qualities.xml': '<chummer><qualities /></chummer>',
	'data/skills.xml':
		'<chummer><skills><skill><id>33333333-3333-3333-3333-333333333333</id><name>Pistols</name><attribute>AGI</attribute><category>Combat Active</category><default>True</default></skill></skills></chummer>',
	'data/metatypes.xml':
		'<chummer><metatypes><metatype><id>22222222-2222-2222-2222-222222222222</id><name>Ork</name><bodmin>4</bodmin><bodmax>9</bodmax><bodaug>13</bodaug><agimin>1</agimin><agimax>6</agimax><agiaug>10</agiaug></metatype></metatypes></chummer>'
};

const file = strToU8(`<?xml version="1.0" encoding="utf-8"?>
<character>
  <appversion>5.202.0</appversion>
  <name>Grit</name>
  <metatype>Ork</metatype>
  <buildmethod>Karma</buildmethod>
  <created>True</created>
  <attributes>
    <attribute><name>BOD</name><base>1</base><karma>0</karma></attribute>
    <attribute><name>AGI</name><base>3</base><karma>0</karma></attribute>
  </attributes>
  <newskills><skills>
    <skill><suid>33333333-3333-3333-3333-333333333333</suid><guid>a0000000-0000-0000-0000-000000000010</guid><base>4</base><karma>0</karma></skill>
  </skills></newskills>
</character>`);

let t: TestDb;
let dir: string;
let storage: PackStorage;
let id: string;
let rulesetId: string;
const alice = { id: 'alice', role: 'user' };
const bob = { id: 'bob', role: 'user' };

beforeAll(async () => {
	t = await createTestDb();
	dir = mkdtempSync(join(tmpdir(), 'chummer-sheets-'));
	storage = new PackStorage(dir);
	for (const u of [alice, bob])
		await t.db.insert(schema.user).values({
			id: u.id,
			name: u.id,
			username: u.id,
			email: `${u.id}@users.invalid`,
			role: u.role
		});
	const zip = zipSync(
		Object.fromEntries(Object.entries(tinyBase).map(([k, v]) => [k, strToU8(v)]))
	);
	const { added } = await importPackUpload(t.db, storage, {
		bytes: zip,
		fileName: 'data.zip',
		uploadedBy: null
	});
	rulesetId = (await createRuleset(t.db, { name: 'Core', basePackId: added[0].id })).id;
	const [out] = await importCharacters(t.db, storage, {
		owner: alice,
		rulesetId,
		files: [{ name: 'grit.chum5', bytes: file }]
	});
	if (!out?.ok) throw new Error('import failed');
	id = out.id;
});
afterAll(async () => {
	await t.cleanup();
	rmSync(dir, { recursive: true, force: true });
});

describe('sheetFor', () => {
	it('builds the sheet from the document and the ruleset', async () => {
		const row = (await getCharacter(t.db, alice, id))!;
		const sheet = await sheetFor(t.db, storage, row);
		expect(sheet.name).toBe('Grit');
		expect(sheet.attributes.find((a) => a.abbrev === 'BOD')!.totalValue).toBe(5);
		expect(sheet.skills.find((s) => s.name === 'Pistols')).toMatchObject({ rating: 4, pool: 8 });
		expect(sheet.derived.physicalCM).toBe(11);
	});
	it('still builds a sheet when the ruleset is gone', async () => {
		const row = (await getCharacter(t.db, alice, id))!;
		const sheet = await sheetFor(t.db, storage, { ...row, rulesetId: null });
		expect(sheet.name).toBe('Grit');
		const broken = await sheetFor(t.db, storage, { ...row, rulesetId: 'missing' });
		expect(broken.skills[0].attribute).toBe('AGI');
	});
});

describe('setDamage', () => {
	it('lets the owner fill boxes, clamped to the monitor', async () => {
		expect(await setDamage(t.db, alice, id, 'physical', 3, 11)).toEqual({
			physical: 3,
			stun: 0,
			edge: 0
		});
		expect(await setDamage(t.db, alice, id, 'stun', 99, 10)).toEqual({
			physical: 3,
			stun: 10,
			edge: 0
		});
		expect(await setDamage(t.db, alice, id, 'stun', -2, 10)).toEqual({
			physical: 3,
			stun: 0,
			edge: 0
		});
		expect(await setDamage(t.db, alice, id, 'edge', 9, 2)).toEqual({
			physical: 3,
			stun: 0,
			edge: 2
		});
		const row = (await getCharacter(t.db, alice, id))!;
		expect(row.version).toBe(5);
		const sheet = await sheetFor(t.db, storage, row);
		expect(sheet.condition.physical).toBe(3);
		expect(sheet.derived.woundModifier).toBe(-1);
	});
	it('refuses other users', async () => {
		expect(await setDamage(t.db, bob, id, 'physical', 1, 11)).toBeUndefined();
	});
});

describe('share links', () => {
	it('creates, lists, resolves and revokes', async () => {
		expect(await createShare(t.db, bob, id)).toBeUndefined();
		const share = (await createShare(t.db, alice, id))!;
		expect(share.token).toMatch(/^[\w-]{22}$/);
		expect((await listShares(t.db, alice, id)).map((s) => s.id)).toEqual([share.id]);
		expect(await listShares(t.db, bob, id)).toEqual([]);
		expect((await getSharedCharacter(t.db, share.token))?.id).toBe(id);
		expect(await getSharedCharacter(t.db, 'nope')).toBeUndefined();
		expect(await getSharedCharacter(t.db, '')).toBeUndefined();
		expect(await revokeShare(t.db, bob, id, share.id)).toBe(false);
		expect(await revokeShare(t.db, alice, id, share.id)).toBe(true);
		expect(await revokeShare(t.db, alice, id, share.id)).toBe(false);
		expect(await getSharedCharacter(t.db, share.token)).toBeUndefined();
	});

	it('hides private notes, the player name and contact notes from shared sheets', () => {
		const sheet = {
			notes: {
				description: 'desc',
				background: 'bg',
				concept: 'con',
				notes: 'owner secret',
				gameNotes: 'gm secret'
			},
			identity: {
				alias: 'Runner',
				playerName: 'Real Name',
				notes: 'owner secret',
				gameNotes: 'gm'
			},
			contacts: [
				{
					...{ id: 'c1', name: 'Fixer', notes: 'owes me a favour', linkedCharacter: 'x1' },
					...{ campaignContact: 'k1', about: 'for the players' }
				}
			],
			gear: [{ name: 'Bag', notes: 'hid it', children: [{ name: 'Key', notes: 'hid it' }] }],
			customImprovements: [{ name: 'Luck', notes: 'hid it' }]
		} as unknown as Sheet;
		const out = redactSharedSheet(sheet);
		expect(out.notes).toEqual({
			description: 'desc',
			background: 'bg',
			concept: 'con',
			notes: '',
			gameNotes: ''
		});
		expect(out.identity.playerName).toBe('');
		expect(out.identity.notes).toBe('');
		expect(out.identity.gameNotes).toBe('');
		expect(out.identity.alias).toBe('Runner');
		expect(out.contacts).toEqual([{ id: 'c1', name: 'Fixer' }]);
		expect(out.gear).toEqual([{ name: 'Bag', children: [{ name: 'Key' }] }]);
		expect(out.customImprovements).toEqual([{ name: 'Luck' }]);
		// The original sheet is left untouched.
		expect(sheet.notes.gameNotes).toBe('gm secret');
	});

	it('leaves out text that comes from the owner’s own file', () => {
		const texts = [{ label: 'Note', text: 'x' }];
		const item = { name: 'Bag', effects: [], stats: [], texts };
		const known = { ...item, record: { file: 'gear.xml', id: '1' } };
		expect(redactSharedInfo({ a: item, b: known })).toEqual({
			a: { ...item, texts: [] },
			b: known
		});
	});
});

describe('imports whose saved improvements were all read as off', () => {
	it('reads them from the file again, once', async () => {
		const improvement = `<improvements><improvement>
			<improvedname>Pistols</improvedname><sourcename>Metatype</sourcename><val>2</val><rating>1</rating>
			<improvementttype>Skill</improvementttype><improvementsource>Metatype</improvementsource>
			<custom>False</custom><addtorating>0</addtorating><enabled>1</enabled>
		</improvement></improvements></character>`;
		const [out] = await importCharacters(t.db, storage, {
			owner: alice,
			rulesetId,
			files: [
				{
					name: 'new.chum5',
					bytes: strToU8(strFromU8(file).replace('</character>', improvement))
				}
			]
		});
		if (!out?.ok) throw new Error('import failed');
		const imports = schema.characterImports;
		const mine = eq(imports.characterId, out.id);
		const saved = async () =>
			(await t.db.select().from(imports).where(mine))[0].savedImprovements as Improvement[];
		const pool = async () => {
			const row = (await getCharacter(t.db, alice, out.id))!;
			return (await sheetFor(t.db, storage, row)).skills[0].pool;
		};
		const right = await pool();
		const good = await saved();
		expect(good.map((i) => i.enabled)).toEqual([true]);

		const off = good.map((i) => ({ ...i, enabled: false }));
		await t.db.update(imports).set({ savedImprovements: off }).where(mine);
		expect(await pool()).toBe(right);
		expect(await saved()).toEqual(good);

		// A file that cannot be read leaves the improvements as they are.
		await t.db
			.update(imports)
			.set({ savedImprovements: off, file: Buffer.from('no') })
			.where(mine);
		expect(await pool()).toBe(right - 2);
		expect(await saved()).toEqual(off);
	});
});
