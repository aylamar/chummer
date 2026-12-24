// SPDX-License-Identifier: GPL-3.0-or-later
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compileRuleset, type DataRecord } from '@chummer/data';
import { buildSheet, nuyenOfItems } from '@chummer/engine';
import { describe, expect, it } from 'vitest';
import { exportChum5 } from './export.ts';
import { importChum5 } from './import.ts';
import { RulesIndex } from './link.ts';
import {
	resolveSettings,
	savedSettings,
	settingsMatchScore,
	type SavedSettings
} from './settings-match.ts';

const ROOT = resolve(import.meta.dirname, '../../../.fixtures');
const DATA = join(ROOT, 'data');
const CHARACTERS = join(ROOT, 'characters');
const have = existsSync(DATA) && existsSync(CHARACTERS);

const saved = (over: Partial<SavedSettings> = {}): SavedSettings => ({
	key: 'default.xml',
	buildMethod: 'Priority',
	created: false,
	legacyMaxKarma: 25,
	legacyMaxNuyen: 10,
	books: ['SR5'],
	customData: [],
	...over
});

describe('savedSettings', () => {
	it('reads the settings key, build method, legacy maximums, books and custom data', () => {
		const ch = {
			n: 'character',
			c: [
				{ n: 'settings', t: 'default.xml' },
				{ n: 'buildmethod', t: 'SumtoTen' },
				{ n: 'created', t: 'False' },
				{ n: 'maxkarma', t: '35' },
				{ n: 'maxnuyen', t: '25' },
				{
					n: 'sources',
					c: [
						{ n: 'source', t: 'SR5' },
						{ n: 'source', t: 'RG' }
					]
				},
				{
					n: 'customdatadirectorynames',
					c: [{ n: 'directoryname', t: 'ShadowNET Rules' }]
				}
			]
		};
		expect(savedSettings(ch)).toEqual({
			key: 'default.xml',
			buildMethod: 'SumtoTen',
			created: false,
			legacyMaxKarma: 35,
			legacyMaxNuyen: 25,
			books: ['SR5', 'RG'],
			customData: ['ShadowNET Rules']
		});
	});

	it("uses the stock setting's maximums when the save has none", () => {
		const s = savedSettings({ n: 'character', c: [] });
		expect([s.legacyMaxKarma, s.legacyMaxNuyen, s.created]).toEqual([25, 10, false]);
	});
});

describe('an imported settings file', () => {
	const setting = (id: string, name: string, points: string): DataRecord => ({
		id,
		name,
		node: {
			n: 'setting',
			c: [
				{ n: 'buildmethod', t: 'Priority' },
				{ n: 'buildpoints', t: points },
				{ n: 'books', c: [{ n: 'book', t: 'SR5' }] }
			]
		}
	});
	const stock = setting('223a11ff-80e0-428b-89a9-6ef1c243b8b6', 'Standard', '25');
	const file = setting('My Table.xml', 'My Table', '25');

	it('is used by characters that name it, whatever the case', () => {
		const hit = resolveSettings(saved({ key: 'my table.XML' }), [stock, file]);
		expect(hit).toEqual({ record: file, replaced: false });
	});

	it('competes with the built-in settings for characters that name another file', () => {
		const books = ['SR5', 'RG'];
		const hit = resolveSettings(saved({ key: 'Other.xml', books }), [file, stock]);
		expect(hit).toEqual({ record: file, replaced: true });
	});
});

describe.skipIf(!have)('settings of the built-in options', () => {
	const records = (): DataRecord[] => {
		const bundle = compileRuleset({
			base: { 'settings.xml': readFileSync(join(DATA, 'settings.xml'), 'utf8') }
		}).bundle;
		return bundle.files['settings.xml']!.settings!;
	};
	const pick = (s: SavedSettings) => resolveSettings(s, records())!;

	it('keeps a known setting', () => {
		const r = pick(saved({ key: '33e5317f-12aa-416e-816e-3b8b6ad95712' }));
		expect(r.replaced).toBe(false);
		expect(r.record.name.trim()).toBe('Prime Runner');
	});

	it('swaps a known setting whose build method differs from a character in creation', () => {
		const r = pick(saved({ key: '223a11ff-80e0-428b-89a9-6ef1c243b8b6', buildMethod: 'Karma' }));
		expect(r.replaced).toBe(true);
		expect(r.record.name.trim()).toBe('Point Buy');
	});

	it('keeps a known setting of a created character whatever the build method', () => {
		const r = pick(
			saved({ key: '223a11ff-80e0-428b-89a9-6ef1c243b8b6', buildMethod: 'Karma', created: true })
		);
		expect(r.replaced).toBe(false);
	});

	it('matches an old Prime Runner save by its build karma and nuyen maximum', () => {
		const r = pick(saved({ legacyMaxKarma: 35, legacyMaxNuyen: 25 }));
		expect(r.replaced).toBe(true);
		expect(r.record.name.trim()).toBe('Prime Runner');
	});

	it('weighs missing books above the build karma', () => {
		// Sum-to-Ten Improved brings a custom data pack; plain Sum-to-Ten wins without one.
		const r = pick(saved({ buildMethod: 'SumtoTen', legacyMaxKarma: 35, legacyMaxNuyen: 25 }));
		expect(r.record.name.trim()).toBe('Sum-to-Ten');
		// With the books of Full House, its Sum-to-Ten variant fits best.
		const fullHouse = records().find((x) => x.name.trim() === 'Full House (Sum-to-Ten)')!;
		const books = (fullHouse.node as { c?: { n: string; c?: { t?: string }[] }[] })
			.c!.find((c) => c.n === 'books')!
			.c!.map((b) => b.t ?? '');
		expect(pick(saved({ buildMethod: 'SumtoTen', books })).record.name.trim()).toBe(
			'Full House (Sum-to-Ten)'
		);
	});

	it('scores created characters by their build method and capped differences', () => {
		const [standard] = records();
		const option = {
			record: standard!,
			buildMethod: 'Karma',
			builtIn: true,
			buildKarma: 800,
			nuyenMaximumBP: 235,
			books: ['SR5'],
			customData: ['A', 'B']
		};
		const s = saved({ created: true, customData: ['B', 'C'] });
		// Build method (-4), karma (-2), nuyen (-2); custom data: A missing (-2*5), B moved
		// (-1*5), C not offered (-1*2*5).
		expect(2147483647 - settingsMatchScore(s, option)).toBe(4 + 2 + 2 + 10 + 5 + 10);
		// In creation: half the range off for another build method on the same side of the priority
		// tables, the distance of the karma and nuyen maximums, and the custom data at baseline 7.
		const inCreation = { ...s, created: false, buildMethod: 'LifeModule', customData: [] };
		expect(2147483647 - settingsMatchScore(inCreation, option)).toBe(
			Math.floor(2147483647 / 2) + Math.ceil(Math.hypot(775, 225)) + 2 ** 2 * 7
		);
	});

	it('returns nothing without settings records', () => {
		expect(resolveSettings(saved(), [])).toBeUndefined();
	});
});

describe.skipIf(!have)('imported sample characters', () => {
	const rules = () => {
		const base: Record<string, string> = {};
		for (const f of readdirSync(DATA))
			if (f.endsWith('.xml')) base[f] = readFileSync(join(DATA, f), 'utf8');
		return new RulesIndex(compileRuleset({ base }).bundle);
	};

	it('get the setting Chummer swaps in for "default.xml", with a note', () => {
		const r = rules();
		const { character, report } = importChum5(
			new Uint8Array(readFileSync(join(CHARACTERS, 'Apex Predator.chum5'))),
			{ rules: r }
		);
		const record = r.bundle.files['settings.xml']!.settings!.find(
			(s) => s.id === character.settings
		);
		expect(record?.name.trim()).toBe('Full House (Sum-to-Ten)');
		expect(report.upgrades.changes).toContain(
			'Settings "default.xml" replaced with "Full House (Sum-to-Ten)", the closest built-in setting'
		);
	});

	it('keep the price picked for a Variable cost, and export it again', () => {
		const r = rules();
		const { character } = importChum5(
			new Uint8Array(readFileSync(join(CHARACTERS, 'SCSi.chum5'))),
			{ rules: r }
		);
		const gland = character.cyberware.find((w) => w.name.startsWith('Chemical Gland'))!;
		const psyche = gland.gear[0]!;
		expect(psyche.name).toBe('Psyche');
		expect(psyche.cost).toBe('200');
		// The gland costs 20,000 + 99 x its chemical's cost, plus the chemical (Chummer: 40,000).
		const only = {
			...character,
			gear: [],
			weapons: [],
			armor: [],
			vehicles: [],
			lifestyles: [],
			drugs: [],
			stackedFoci: [],
			initiationGrades: [],
			cyberware: [gland]
		};
		expect(nuyenOfItems(only, r)).toBe(40000);
		// Items with a fixed cost keep one only where Chummer saved a price the data no longer has
		// (each item's Load reads the saved <cost>).
		const wareRecordCost = (w: (typeof character.cyberware)[number]) =>
			r.find('cyberware', w.sourceId, w.name)?.node.c?.find((c) => c.n === 'cost')?.t;
		for (const w of character.cyberware)
			if (w.cost !== undefined) expect(w.cost).not.toBe(wareRecordCost(w));
		// SCSi's Cybereyes were saved when the data priced them as FixedValues(...).
		expect(character.cyberware.find((w) => w.cost !== undefined)?.cost).toBe(
			'FixedValues(4000,6000,10000,14000)'
		);
		const xml = exportChum5(character, { rules: r, improvements: [], karma: 0, nuyen: 0 });
		expect(xml).toMatch(/<name>Psyche<\/name>[\s\S]*?<cost>200<\/cost>/);
	});

	it('keep the specializations and accuracy saved with a weapon, and export them again', () => {
		const r = rules();
		const load = (file: string, weapon: string) => {
			const { character, savedImprovements } = importChum5(
				new Uint8Array(readFileSync(join(CHARACTERS, file))),
				{ rules: r }
			);
			const sheet = buildSheet(character, { rules: r, improvements: savedImprovements });
			return {
				saved: character.weapons.find((w) => w.name === weapon)?.saved,
				sheet: sheet.weapons.find((w) => w.name === weapon)!,
				xml: exportChum5(character, { rules: r, improvements: [], karma: 0, nuyen: 0 })
			};
		};
		// Saved with no spec; the data now says Semi-Automatics. Chummer's pool is 11, not 13.
		const streetline = load('BLUE.chum5', 'Streetline Special');
		expect(streetline.saved).toMatchObject({ spec: '' });
		expect(streetline.sheet.pool).toBe(11);
		expect(streetline.xml).toMatch(
			/<name>Streetline Special<\/name>(?:(?!<\/weapon>)[\s\S])*<spec \/>/
		);
		// Saved with accuracy 4; the data now says 3. Chummer's accuracy is 7 with its accessories.
		const phantom = load('Gangerbean.chum5', 'Browning Phantom');
		expect(phantom.saved).toEqual({ accuracy: '4' });
		expect(phantom.sheet.accuracy).toBe('7');
	});

	it('list the custom data a setting loads, and move weapons a mount cannot hold (Serpent)', () => {
		const { character, report } = importChum5(
			new Uint8Array(readFileSync(join(CHARACTERS, 'Serpent.chum5'))),
			{ rules: rules() }
		);
		// default.xml becomes Shadowrun Missions Chicago, which loads Shadowrun Missions Rules.
		expect(report.customData).toContain('Shadowrun Missions Rules');
		// The Bumblebee's heavy mount holds one weapon; WeaponMount.Load moves the Desert Strike.
		const bee = character.vehicles.find((v) => v.name === 'F-B Bumblebee')!;
		expect(bee.weaponMounts[0]!.weapons.map((w) => w.name)).toEqual(['Stoner-Ares M202']);
		expect(character.weapons.map((w) => w.name)).toContain('Ares Desert Strike');
	});
});
