// SPDX-License-Identifier: GPL-3.0-or-later
import { mkdtempSync, readdirSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { zipSync, strToU8 } from 'fflate';
import type { RulesBundle } from '@chummer/data';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../db/test-db.ts';
import { deletePack, getPack, hashFiles, importPackUpload, listPacks, unzipXml } from './packs.ts';
import {
	compileRulesetById,
	createRuleset,
	deleteRuleset,
	getCompileReport,
	getCompiledGz,
	getDefaultRuleset,
	getRuleset,
	listRulesets,
	loadBundle,
	updateRuleset
} from './rulesets.ts';
import { PackStorage } from './storage.ts';

const fixtures = resolve(import.meta.dirname, '../../../../../../.fixtures');
const haveFixtures = existsSync(join(fixtures, 'data'));

const tinyBase = {
	'data/books.xml':
		'<chummer><books><book><id>b1</id><name>Core</name><code>SR5</code></book><book><id>b2</id><name>Other</name><code>X</code></book></books></chummer>',
	'data/qualities.xml':
		'<chummer><qualities><quality><id>q1</id><name>Lucky</name><karma>12</karma><source>SR5</source></quality><quality><id>q2</id><name>Odd</name><source>X</source></quality></qualities></chummer>',
	'data/skills.xml': '<chummer><skills /></chummer>',
	'data/readme.txt': 'ignored'
};
const tinyCustom = {
	'House Rules/manifest.xml': '<manifest><guid>g-1</guid><version>3</version></manifest>',
	'House Rules/amend_qualities.xml':
		'<chummer><qualities><quality><id>q1</id><karma>7</karma></quality></qualities></chummer>'
};
const zip = (files: Record<string, string>) =>
	zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));

let t: TestDb;
let dir: string;
let storage: PackStorage;
beforeAll(async () => {
	t = await createTestDb();
	dir = mkdtempSync(join(tmpdir(), 'chummer-packs-'));
	storage = new PackStorage(dir);
});
afterAll(async () => {
	await t.cleanup();
	rmSync(dir, { recursive: true, force: true });
});

describe('pack uploads', () => {
	it('unzips XML only and hashes independent of order', () => {
		const files = unzipXml(zip({ 'a.xml': '﻿<a/>', 'b.txt': 'x', '../evil.xml': '<x/>' }));
		expect(files).toEqual({ 'a.xml': '<a/>' });
		expect(hashFiles({ a: '1', b: '2' })).toBe(hashFiles({ b: '2', a: '1' }));
		expect(hashFiles({ a: '1' })).not.toBe(hashFiles({ a: '2' }));
	});

	it('rejects non-zips and zips without Chummer data', async () => {
		await expect(
			importPackUpload(t.db, storage, {
				bytes: strToU8('nope'),
				fileName: 'x.zip',
				uploadedBy: null
			})
		).rejects.toThrow('not a valid zip');
		await expect(
			importPackUpload(t.db, storage, {
				bytes: zip({ 'a.xml': '<a/>' }),
				fileName: 'x.zip',
				uploadedBy: null
			})
		).rejects.toThrow('No Chummer data found');
	});

	it('stores base and custom packs, and recognises re-uploads', async () => {
		const r = await importPackUpload(t.db, storage, {
			bytes: zip({ ...tinyBase, ...tinyCustom }),
			fileName: 'chummer.zip',
			uploadedBy: null
		});
		expect(r.added.map((p) => [p.kind, p.name])).toEqual([
			['base', 'data'],
			['custom', 'House Rules']
		]);
		const custom = r.added[1];
		expect(custom).toMatchObject({ manifestGuid: 'g-1', version: '3', fileCount: 1 });
		expect(await storage.read(custom.id)).toEqual({
			'amend_qualities.xml': tinyCustom['House Rules/amend_qualities.xml']
		});
		const again = await importPackUpload(t.db, storage, {
			bytes: zip(tinyCustom),
			fileName: 'again.zip',
			uploadedBy: null
		});
		expect(again.added).toEqual([]);
		expect(again.existing.map((p) => p.id)).toEqual([custom.id]);
		expect((await listPacks(t.db)).length).toBe(2);
	});

	it('refuses unsafe pack ids and paths in storage', async () => {
		await expect(storage.write('../x', {})).rejects.toThrow('Invalid pack id');
		await expect(storage.write('ok', { '../../escape.xml': 'x' })).rejects.toThrow('Unsafe path');
	});
});

describe('rulesets', () => {
	it('validates, creates the first ruleset as default, compiles and caches', async () => {
		const [base, custom] = [
			(await listPacks(t.db)).find((p) => p.kind === 'base')!,
			(await listPacks(t.db)).find((p) => p.kind === 'custom')!
		];
		await expect(createRuleset(t.db, { name: ' ', basePackId: base.id })).rejects.toThrow('name');
		await expect(createRuleset(t.db, { name: 'X', basePackId: custom.id })).rejects.toThrow(
			'base data'
		);
		await expect(
			createRuleset(t.db, { name: 'X', basePackId: base.id, customPackIds: [base.id] })
		).rejects.toThrow('custom packs');
		await expect(
			createRuleset(t.db, { name: 'X', basePackId: base.id, defaultBuildMethod: 'Nope' as never })
		).rejects.toThrow('build method');

		const rs = await createRuleset(t.db, {
			name: 'House',
			basePackId: base.id,
			customPackIds: [custom.id],
			enabledBooks: ['SR5']
		});
		expect(rs.isDefault).toBe(true);
		const second = await createRuleset(t.db, { name: 'Plain', basePackId: base.id });
		expect(second.isDefault).toBe(false);
		expect((await getDefaultRuleset(t.db))?.id).toBe(rs.id);

		const first = await compileRulesetById(t.db, storage, rs.id);
		expect(first.cached).toBe(false);
		expect(first.report.files.find((f) => f.file === 'qualities.xml')?.customFiles).toEqual([
			'House Rules/amend_qualities.xml'
		]);
		const again = await compileRulesetById(t.db, storage, rs.id);
		expect(again).toMatchObject({ hash: first.hash, cached: true });
		expect((await getRuleset(t.db, rs.id))?.compiledHash).toBe(first.hash);

		const gz = await getCompiledGz(t.db, first.hash);
		const bundle = JSON.parse(gunzipSync(gz!).toString('utf8')) as RulesBundle;
		expect(bundle.enabledBooks).toEqual(['SR5']);
		const lucky = bundle.files['qualities.xml'].qualities.find((q) => q.id === 'q1');
		expect(lucky?.node.c?.find((c) => c.n === 'karma')?.t).toBe('7');
		expect((await loadBundle(t.db, first.hash))?.books).toHaveLength(2);
		expect(await loadBundle(t.db, 'missing')).toBeUndefined();
		expect((await getCompileReport(t.db, first.hash))?.files.length).toBeGreaterThan(0);

		// Changing the books changes the hash; making it default moves the flag.
		const updated = await updateRuleset(t.db, second.id, {
			name: 'Plain',
			basePackId: base.id,
			isDefault: true
		});
		expect(updated.compiledHash).toBeNull();
		expect((await getDefaultRuleset(t.db))?.id).toBe(second.id);
		const plain = await compileRulesetById(t.db, storage, second.id);
		expect(plain.hash).not.toBe(first.hash);

		await expect(updateRuleset(t.db, 'nope', { name: 'x', basePackId: base.id })).rejects.toThrow(
			'not found'
		);
		await expect(compileRulesetById(t.db, storage, 'nope')).rejects.toThrow('not found');

		// Packs in use cannot be deleted.
		expect(await deletePack(t.db, storage, custom.id)).toMatch(/House/);
		await deleteRuleset(t.db, rs.id);
		expect(await deletePack(t.db, storage, custom.id)).toBeNull();
		expect(await getPack(t.db, custom.id)).toBeUndefined();
		expect((await listRulesets(t.db)).map((r) => r.name)).toEqual(['Plain']);
	});
});

describe.skipIf(!haveFixtures)('real Chummer data', () => {
	it(
		'uploads and compiles the full data folder with a sample pack',
		{ timeout: 60_000 },
		async () => {
			const files: Record<string, string> = {};
			for (const f of readdirSync(join(fixtures, 'data')).filter((f) => f.endsWith('.xml')))
				files[`data/${f}`] = readFileSync(join(fixtures, 'data', f), 'utf8');
			const packDir = join(fixtures, 'customdata', 'Bone Lacing Adds to Body');
			for (const f of readdirSync(packDir))
				files[`customdata/Bone Lacing/${f}`] = readFileSync(join(packDir, f), 'utf8');
			const own = await createTestDb();
			try {
				const r = await importPackUpload(own.db, storage, {
					bytes: zip(files),
					fileName: 'all.zip',
					uploadedBy: null
				});
				const base = r.added.find((p) => p.kind === 'base')!;
				const custom = r.added.find((p) => p.kind === 'custom')!;
				const rs = await createRuleset(own.db, {
					name: 'SR5',
					basePackId: base.id,
					customPackIds: [custom.id]
				});
				const c = await compileRulesetById(own.db, storage, rs.id);
				expect(c.report.files.filter((f) => f.parseError)).toEqual([]);
				expect(c.report.files.find((f) => f.file === 'cyberware.xml')?.mergeIssues).toEqual([]);
				const gz = await getCompiledGz(own.db, c.hash);
				expect(gz!.byteLength).toBeLessThan(2 * 1024 * 1024);
			} finally {
				await own.cleanup();
			}
		}
	);
});
