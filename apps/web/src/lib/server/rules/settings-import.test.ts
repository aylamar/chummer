// SPDX-License-Identifier: GPL-3.0-or-later
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../db/test-db.ts';
import { importPackUpload } from './packs.ts';
import {
	compileRulesetById,
	createRuleset,
	getRuleset,
	loadBundle,
	rulesetSettings,
	settingsFileOf,
	updateRuleset
} from './rulesets.ts';
import { booksIn, draftFromSettings, MAX_SETTINGS_BYTES } from './settings-import.ts';
import { PackStorage } from './storage.ts';

const GUID = '2d4f861b-02e4-4689-938b-6db6a77b765f';
const book = (code: string, name: string, extra = '') =>
	`<book><id>${code}</id><name>${name}</name><code>${code}</code>${extra}</book>`;
const files = {
	'data/books.xml': `<chummer><books>${book('SR5', 'Core', '<permanent />')}${book('RG', 'Run &amp; Gun')}</books></chummer>`,
	'data/qualities.xml': '<chummer><qualities /></chummer>',
	'data/skills.xml': '<chummer><skills /></chummer>',
	'data/settings.xml':
		'<chummer><settings><setting><id>223a11ff-80e0-428b-89a9-6ef1c243b8b6</id><name>Standard</name><buildmethod>Priority</buildmethod><buildpoints>25</buildpoints><restrictedcostmultiplier>1</restrictedcostmultiplier><karmacost><karmaattribute>5</karmaattribute></karmacost></setting></settings></chummer>',
	'House Rules/manifest.xml': `<manifest><guid>${GUID}</guid><version>3</version></manifest>`,
	'House Rules/custom_books.xml': `<chummer><books>${book('HR', 'House')}</books></chummer>`
};
const dir = (key: string, order: number) =>
	`<customdatadirectoryname><directoryname>${key}</directoryname><order>${order}</order><enabled>True</enabled></customdatadirectoryname>`;
const settings = (body: string) =>
	strToU8(
		`<settings><id>00000000-0000-0000-0000-000000000000</id><name>My Table</name>${body}<karmacost><karmaattribute>4</karmaattribute></karmacost></settings>`
	);

let t: TestDb;
let tmp: string;
let storage: PackStorage;
beforeAll(async () => {
	t = await createTestDb();
	tmp = mkdtempSync(join(tmpdir(), 'chummer-settings-'));
	storage = new PackStorage(tmp);
});
afterAll(async () => {
	await t.cleanup();
	rmSync(tmp, { recursive: true, force: true });
});

const draft = (body: string, fileName = 'My Table.xml') =>
	draftFromSettings(t.db, storage, { fileName, bytes: settings(body) });

describe('importing a settings file', () => {
	it('needs base data and a settings file of sane size', async () => {
		await expect(draft('')).rejects.toThrow('data folder first');
		await expect(
			draftFromSettings(t.db, storage, {
				fileName: 'a.xml',
				bytes: new Uint8Array(MAX_SETTINGS_BYTES + 1)
			})
		).rejects.toThrow('too large');
	});

	it('drafts a ruleset, saves it and updates it from the same file', async () => {
		const { added } = await importPackUpload(t.db, storage, {
			bytes: zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))),
			fileName: 'all.zip',
			uploadedBy: null
		});
		const [base, custom] = added;
		const d = await draft(
			`<books><book>RG</book><book>HR</book><book>ZZ</book></books><buildmethod>Karma</buildmethod><restrictedcostmultiplier>3</restrictedcostmultiplier><customdatadirectorynames>${dir('Gone', 0)}${dir(`${GUID}&gt;3`, 1)}${dir(`${GUID.replace('2d', '3d')}&gt;1`, 2)}</customdatadirectorynames>`
		);
		expect(d).toMatchObject({
			rulesetId: null,
			fileName: 'My Table.xml',
			name: 'My Table',
			basePackId: base.id,
			customPackIds: [custom.id],
			// SR5 is permanent, so it is on although the file leaves it out.
			enabledBooks: ['RG', 'HR', 'ZZ', 'SR5'],
			defaultBuildMethod: 'Karma',
			missingCustomData: ['Gone', `${GUID.replace('2d', '3d')} (version 1)`],
			unknownBooks: ['ZZ'],
			ignored: [{ option: 'restrictedcostmultiplier', value: '3', standard: '1' }]
		});

		const input = { ...d, settingsFile: { fileName: d.fileName, xml: d.xml } };
		const rs = await createRuleset(t.db, input);
		const first = await compileRulesetById(t.db, storage, rs.id);
		expect(first.report.ignoredSettings).toEqual(d.ignored);
		const bundle = await loadBundle(t.db, first.hash);
		expect(bundle!.files['settings.xml'].settings.map((r) => r.id)).toContain('My Table.xml');

		// Editing without a file keeps the settings; a new file changes the bundle.
		expect(settingsFileOf(await updateRuleset(t.db, rs.id, d))).toEqual(input.settingsFile);
		expect((await compileRulesetById(t.db, storage, rs.id)).cached).toBe(true);
		const again = await draft('<buildmethod>Priority</buildmethod>', 'my table.xml');
		expect(again).toMatchObject({ rulesetId: rs.id, enabledBooks: ['SR5'], ignored: [] });
		await updateRuleset(t.db, rs.id, {
			...again,
			settingsFile: { fileName: again.fileName, xml: again.xml }
		});
		expect((await compileRulesetById(t.db, storage, rs.id)).hash).not.toBe(first.hash);
		expect(rulesetSettings((await getRuleset(t.db, rs.id))!)?.buildMethod).toBe('Priority');

		// Null removes it.
		expect(
			settingsFileOf(await updateRuleset(t.db, rs.id, { ...d, settingsFile: null }))
		).toBeUndefined();
		await expect(
			createRuleset(t.db, { ...d, settingsFile: { fileName: 'x.xml', xml: '<a/>' } })
		).rejects.toThrow('not a Chummer settings file');
	});

	it('reads books with their names and permanent flag', () => {
		expect(booksIn(files['data/books.xml'])).toEqual([
			{ code: 'SR5', name: 'Core', permanent: true },
			{ code: 'RG', name: 'Run & Gun', permanent: false }
		]);
	});
});
