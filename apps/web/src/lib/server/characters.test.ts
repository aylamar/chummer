// SPDX-License-Identifier: GPL-3.0-or-later
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
	characterStats,
	cleanTags,
	deleteCharacter,
	duplicateCharacter,
	listTags,
	setTags,
	getCharacter,
	getCharacterImport,
	importCharacters,
	listCharacters,
	MAX_CHARACTER_BYTES,
	MAX_IMPORT_BYTES,
	MAX_IMPORT_FILES
} from './characters.ts';
import * as schema from './db/schema.ts';
import { addPortrait, listPortraits } from './portraits.ts';
import { createTestDb, type TestDb } from './db/test-db.ts';
import { importPackUpload } from './rules/packs.ts';
import { createRuleset } from './rules/rulesets.ts';
import { PackStorage } from './rules/storage.ts';

const fixtures = resolve(import.meta.dirname, '../../../../../.fixtures');
const sample = join(fixtures, 'characters', 'Barrett.chum5');

const tinyBase = {
	'data/books.xml':
		'<chummer><books><book><id>b1</id><name>Core</name><code>SR5</code></book></books></chummer>',
	'data/qualities.xml':
		'<chummer><qualities><quality><id>11111111-1111-1111-1111-111111111111</id><name>Lucky</name></quality></qualities></chummer>',
	'data/skills.xml': '<chummer><skills /></chummer>',
	'data/metatypes.xml':
		'<chummer><metatypes><metatype><id>22222222-2222-2222-2222-222222222222</id><name>Ork</name></metatype></metatypes></chummer>'
};

const character = (name: string, alias = '', metatype = 'Ork') =>
	strToU8(`<?xml version="1.0" encoding="utf-8"?>
<character>
  <appversion>5.202.0</appversion>
  <name>${name}</name><alias>${alias}</alias>
  <metatype>${metatype}</metatype>
  <buildmethod>Karma</buildmethod>
  <created>True</created>
  <sources><source>SR5</source></sources>
  <qualities>
    <quality><guid>a0000000-0000-0000-0000-000000000001</guid><name>Lucky</name><qualitytype>Positive</qualitytype></quality>
    <quality><guid>a0000000-0000-0000-0000-000000000002</guid><name>Gone</name><qualitytype>Positive</qualitytype></quality>
  </qualities>
</character>`);

let t: TestDb;
let dir: string;
let storage: PackStorage;
let rulesetId: string;
const alice = { id: 'alice', role: 'user' };
const bob = { id: 'bob', role: 'user' };
const admin = { id: 'root', role: 'admin' };

beforeAll(async () => {
	t = await createTestDb();
	dir = mkdtempSync(join(tmpdir(), 'chummer-chars-'));
	storage = new PackStorage(dir);
	for (const u of [alice, bob, admin])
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
});
afterAll(async () => {
	await t.cleanup();
	rmSync(dir, { recursive: true, force: true });
});

describe('importCharacters', () => {
	it('imports each file on its own and keeps the original and report', async () => {
		const out = await importCharacters(t.db, storage, {
			owner: alice,
			rulesetId,
			files: [
				{ name: 'rook.chum5', bytes: character('Rook Tester', 'Rook') },
				{ name: 'broken.chum5', bytes: strToU8('not xml at all') },
				{ name: 'huge.chum5', bytes: new Uint8Array(MAX_IMPORT_BYTES + 1) },
				{ name: 'Nameless.chum5', bytes: character('', '', 'Elf') }
			]
		});
		expect(out.map((o) => [o.fileName, o.ok, o.ok ? o.name : o.error])).toEqual([
			['rook.chum5', true, 'Rook'],
			['broken.chum5', false, 'This is not a Chummer character file (.chum5 or .chum5lz)'],
			['huge.chum5', false, 'The file is too large.'],
			['Nameless.chum5', true, 'Nameless']
		]);
		const rook = out[0];
		if (!rook.ok) throw new Error('expected success');
		expect(rook.report.unmatched.map((u) => u.name)).toEqual(['Gone']);

		const row = await getCharacter(t.db, alice, rook.id);
		expect(row).toMatchObject({
			name: 'Rook',
			metatype: 'Ork',
			buildMethod: 'Karma',
			career: true
		});
		const imp = await getCharacterImport(t.db, alice, rook.id);
		expect(imp).toMatchObject({ fileName: 'rook.chum5', appVersion: '5.202.0' });
		expect(imp!.report.unmatched).toHaveLength(1);
		const [file] = await t.db
			.select({ file: schema.characterImports.file })
			.from(schema.characterImports);
		expect(file.file.toString('utf8')).toContain('<alias>Rook</alias>');
	});

	it('needs a real ruleset', async () => {
		await expect(
			importCharacters(t.db, storage, { owner: alice, rulesetId: 'nope', files: [] })
		).rejects.toThrow('Pick a ruleset.');
	});

	it('refuses characters that would take too long to work out', async () => {
		const pad = (tag: string) =>
			strToU8(new TextDecoder().decode(character('Big')).replace('<sources>', `${tag}<sources>`));
		const files = [
			{ name: 'text.chum5', bytes: pad(`<notes>${'x'.repeat(MAX_CHARACTER_BYTES)}</notes>`) },
			{ name: 'tags.chum5', bytes: pad('<x/>'.repeat(150_000)) }
		];
		const out = await importCharacters(t.db, storage, { owner: alice, rulesetId, files });
		expect(out).toMatchObject([
			{ ok: false, error: expect.stringContaining('too large') as unknown },
			{ ok: false, error: expect.stringContaining('too large') as unknown }
		]);
	});

	it('says so in plain words when the database refuses a character', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		const files = [
			{ name: 'bad.chum5', bytes: character('Bad\0name') },
			{ name: 'good.chum5', bytes: character('Good') }
		];
		const out = await importCharacters(t.db, storage, { owner: bob, rulesetId, files });
		log.mockRestore();
		expect(out).toMatchObject([
			{ ok: false, error: 'The character could not be saved. The file may be damaged.' },
			{ ok: true }
		]);
		if (out[1].ok) await deleteCharacter(t.db, bob, out[1].id);
	});

	it('limits the files in one import and the storage they take', async () => {
		const file = { name: 'x.chum5', bytes: character('X') };
		await expect(
			importCharacters(t.db, storage, {
				owner: admin,
				rulesetId,
				files: Array.from({ length: MAX_IMPORT_FILES + 1 }, () => file)
			})
		).rejects.toThrow('files at a time');
		const opts = { owner: admin, rulesetId, files: [file] };
		expect(await importCharacters(t.db, storage, { ...opts, quota: 10 })).toMatchObject([
			{ ok: false, error: /storage is full/ }
		]);
		const [ok] = await importCharacters(t.db, storage, { ...opts, quota: 1e6 });
		if (!ok.ok) throw new Error('expected success');
		await expect(duplicateCharacter(t.db, admin, ok.id, 10)).rejects.toThrow('storage is full');
		await deleteCharacter(t.db, admin, ok.id);
	});

	it.skipIf(!existsSync(sample))('imports a real sample character', async () => {
		const [r] = await importCharacters(t.db, storage, {
			owner: bob,
			rulesetId,
			files: [{ name: 'Barrett.chum5', bytes: new Uint8Array(readFileSync(sample)) }]
		});
		expect(r).toMatchObject({ ok: true, name: 'Barrett' });
		// Barrett's file carries one mugshot, which becomes the main portrait.
		const portraits = await listPortraits(t.db, bob, r.ok ? r.id : '');
		expect(portraits).toMatchObject([{ position: 0, main: true }]);
	});
});

describe('listing and access', () => {
	it('shows owners their own characters and admins everyone', async () => {
		const mine = await listCharacters(t.db, alice);
		expect(mine.map((c) => c.name).sort()).toEqual(['Nameless', 'Rook']);
		expect(mine[0]).toMatchObject({ ownerName: 'alice', rulesetName: 'Core' });
		// The home page asks for the latest few.
		expect(await listCharacters(t.db, alice, { limit: 1 })).toEqual([mine[0]]);
		expect((await listCharacters(t.db, alice, { allUsers: true })).length).toBe(2);
		const all = await listCharacters(t.db, admin, { allUsers: true });
		expect(all.length).toBeGreaterThanOrEqual(2);
		expect(await listCharacters(t.db, admin)).toEqual([]);
		const alices = await listCharacters(t.db, admin, { allUsers: true, ownerId: alice.id });
		expect(alices.map((c) => c.name).sort()).toEqual(['Nameless', 'Rook']);
		// Owners cannot filter by someone else.
		expect(
			(await listCharacters(t.db, bob, { allUsers: true, ownerId: alice.id })).every(
				(c) => c.ownerName === 'bob'
			)
		).toBe(true);
	});

	it('counts characters and users for the admin overview', async () => {
		const stats = await characterStats(t.db, admin);
		expect(stats.characters).toBeGreaterThanOrEqual(2);
		expect(stats.users).toBeGreaterThanOrEqual(3);
		expect(stats.owners).toBeGreaterThanOrEqual(1);
		expect(stats.career).toBeLessThanOrEqual(stats.characters);
		await expect(characterStats(t.db, alice)).rejects.toThrow('Admins only');
	});

	it('searches by name and metatype, treating wildcards literally', async () => {
		expect((await listCharacters(t.db, alice, { search: 'roo' })).map((c) => c.name)).toEqual([
			'Rook'
		]);
		expect((await listCharacters(t.db, alice, { search: 'elf' })).map((c) => c.name)).toEqual([
			'Nameless'
		]);
		expect(await listCharacters(t.db, alice, { search: '%' })).toEqual([]);
	});

	it('hides other owners characters, except from admins', async () => {
		const [rook] = await listCharacters(t.db, alice, { search: 'Rook' });
		expect(await getCharacter(t.db, bob, rook.id)).toBeUndefined();
		expect(await getCharacterImport(t.db, bob, rook.id)).toBeUndefined();
		expect(await getCharacter(t.db, admin, rook.id)).toBeDefined();
		expect(await deleteCharacter(t.db, bob, rook.id)).toBe(false);
		expect(await deleteCharacter(t.db, alice, rook.id)).toBe(true);
		expect(await getCharacter(t.db, alice, rook.id)).toBeUndefined();
	});
});

describe('tags and copies', () => {
	it('cleans tags', () => {
		expect(cleanTags([' Seattle  run ', 'seattle RUN', '', 'x'.repeat(50)])).toEqual([
			'Seattle run',
			'x'.repeat(40)
		]);
		expect(cleanTags(Array.from({ length: 30 }, (_, i) => `t${i}`))).toHaveLength(20);
	});

	it('tags characters, filters by tag and lists the tags', async () => {
		const [r] = await importCharacters(t.db, storage, {
			owner: alice,
			rulesetId,
			files: [{ name: 'tagged.chum5', bytes: character('Tagged', 'Tag') }]
		});
		const id = r.ok ? r.id : '';
		expect(await setTags(t.db, bob, id, ['nope'])).toBeUndefined();
		expect(await setTags(t.db, alice, id, ['Seattle', 'Mage', 'seattle'])).toEqual([
			'Seattle',
			'Mage'
		]);
		const tagged = await listCharacters(t.db, alice, { tag: 'Mage' });
		expect(tagged.map((c) => c.name)).toEqual(['Tag']);
		expect(tagged[0]).toMatchObject({ tags: ['Seattle', 'Mage'], portraitId: null });
		expect(await listCharacters(t.db, alice, { tag: 'Ork' })).toEqual([]);
		expect(await listTags(t.db, alice)).toEqual(['Mage', 'Seattle']);
	});

	it('duplicates a character with its portraits and import record', async () => {
		const [r] = await importCharacters(t.db, storage, {
			owner: alice,
			rulesetId,
			files: [{ name: 'orig.chum5', bytes: character('Original', '') }]
		});
		const id = r.ok ? r.id : '';
		const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2]);
		await addPortrait(t.db, alice, id, png);
		expect(await duplicateCharacter(t.db, bob, id)).toBeUndefined();
		const copy = (await duplicateCharacter(t.db, alice, id))!;
		const row = (await getCharacter(t.db, alice, copy))!;
		expect(row).toMatchObject({ name: 'Original (copy)', ownerId: 'alice' });
		expect((row.doc as { identity: { name: string } }).identity.name).toBe('Original (copy)');
		expect(await listPortraits(t.db, alice, copy)).toMatchObject([{ main: true }]);
		expect((await getCharacterImport(t.db, alice, copy))?.fileName).toBe('orig.chum5');
		const listed = (await listCharacters(t.db, alice)).find((c) => c.id === copy)!;
		expect(listed.portraitId).not.toBeNull();
		// The alias is used when there is no name.
		const [a] = await importCharacters(t.db, storage, {
			owner: alice,
			rulesetId,
			files: [{ name: 'alias.chum5', bytes: character('', 'Shade') }]
		});
		const aliasCopy = (await duplicateCharacter(t.db, alice, a.ok ? a.id : ''))!;
		const doc = (await getCharacter(t.db, alice, aliasCopy))!.doc as {
			identity: { alias: string };
		};
		expect(doc.identity.alias).toBe('Shade (copy)');
	});
});
