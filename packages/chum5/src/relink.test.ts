// SPDX-License-Identifier: GPL-3.0-or-later
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compileRuleset, type DataRecord, type RulesBundle } from '@chummer/data';
import { buildSheet, collectImprovements, newCharacter, type Character } from '@chummer/engine';
import { describe, expect, it } from 'vitest';
import { importChum5 } from './import.ts';
import { recordFor, RulesIndex, visitItems } from './link.ts';
import { itemsFromOffBooks, relinkCharacter, unmatchedItems } from './relink.ts';

const record = (id: string, name: string, fields: Record<string, string> = {}): DataRecord =>
	({
		id,
		name,
		source: fields.source,
		node: {
			n: 'record',
			c: Object.entries({ id, name, ...fields }).map(([n, t]) => ({ n, t }))
		}
	}) as unknown as DataRecord;

const rulesOf = (
	files: Record<string, Record<string, DataRecord[]>>,
	extra: Partial<RulesBundle> = {}
) => new RulesIndex({ format: 1, books: [], enabledBooks: [], files, ...extra } as RulesBundle);

const runner = (over: Partial<Parameters<typeof newCharacter>[0]> = {}) =>
	newCharacter({ buildMethod: 'Karma', metatype: { name: 'Human' }, ...over });

const settingsOf = (...records: DataRecord[]) => ({ 'settings.xml': { settings: records } });

describe('relinkCharacter', () => {
	const from = rulesOf({
		'metatypes.xml': { metatypes: [record('m1', 'Ganger Ork', { strmax: '9' })] },
		'skills.xml': { skills: [record('s1', 'Chromework', { attribute: 'LOG' })] },
		'gear.xml': {
			gears: [
				record('g1', 'Medkit', { cost: '100' }),
				record('g2', 'Homebrew', { cost: '70' }),
				record('g3', 'Trinket', { cost: 'Variable(20-100)' })
			]
		},
		'weapons.xml': { weapons: [record('w1', 'Predator', { accuracy: '5', cost: '700' })] }
	});
	const doc = runner({
		metatype: { sourceId: 'm1', name: 'Ganger Ork' },
		skills: [{ sourceId: 's1', name: 'Chromework', base: 3 }],
		knowledgeSkills: [{ id: 'k1', sourceId: '', name: 'Bars', type: 'Interest' }],
		gear: [
			{ id: 'i1', sourceId: 'g1', name: 'Medkit' },
			{ id: 'i2', sourceId: 'g2', name: 'Homebrew', cost: '55' },
			{ id: 'i3', sourceId: 'g3', name: 'Trinket' }
		],
		weapons: [{ id: 'i4', sourceId: 'w1', name: 'Predator' }]
	});
	const to = rulesOf({
		'gear.xml': {
			gears: [record('n1', 'Medkit', { cost: '120' }), record('g3', 'Trinket', { cost: '30' })]
		},
		'weapons.xml': { weapons: [record('w1', 'Predator', { accuracy: '6', cost: '700' })] }
	});
	const there = relinkCharacter(doc, from, to);

	it('links by id, then name, and keeps the price and weapon fields the items had', () => {
		const [medkit, , trinket] = there.character.gear;
		expect(medkit).toMatchObject({ sourceId: 'n1', cost: '100' });
		// Nobody picked a price, so it was the lowest.
		expect(trinket).toMatchObject({ sourceId: 'g3', cost: '20' });
		expect(there.character.weapons[0]!.saved).toEqual({ accuracy: '5' });
		expect(there.character.weapons[0]!.cost).toBeUndefined();
	});

	it('keeps a copy of the records the new ruleset lacks', () => {
		expect(there.unmatched.map((u) => u.name)).toEqual(['Ganger Ork', 'Chromework', 'Homebrew']);
		expect(unmatchedItems(there.character, to)).toEqual(there.unmatched);
		const { metatype, skills, gear, knowledgeSkills } = there.character;
		expect(metatype.snapshot?.c).toContainEqual({ n: 'strmax', t: '9' });
		expect(skills[0]!.snapshot?.c).toContainEqual({ n: 'attribute', t: 'LOG' });
		expect(gear[1]).toMatchObject({ sourceId: 'g2', cost: '55' });
		expect(gear[1]!.snapshot?.c).toContainEqual({ n: 'cost', t: '55' });
		expect(knowledgeSkills[0]).not.toHaveProperty('snapshot');
	});

	it('drops the copies again on the way back, and leaves its input alone', () => {
		const back = relinkCharacter(there.character, to, from);
		expect(back.unmatched).toEqual([]);
		expect(JSON.stringify(back.character)).not.toContain('snapshot');
		expect(back.character.gear.map((g) => g.sourceId)).toEqual(['g1', 'g2', 'g3']);
		expect(JSON.stringify(doc)).not.toContain('snapshot');
	});

	it('keeps an item with no record anywhere as it is', () => {
		const none = rulesOf({});
		const out = relinkCharacter(doc, none, none).character;
		expect(out).toEqual(doc);
	});

	it('takes over the settings file of the new ruleset when the build method fits', () => {
		const stock = record('223a', 'Standard', { buildmethod: 'Priority' });
		const table = record('Table.xml', 'Table', { buildmethod: 'Karma', buildpoints: '750' });
		const plain = rulesOf(settingsOf(stock));
		const house = rulesOf(settingsOf(stock, table));
		const building = relinkCharacter(runner(), plain, house).character;
		expect(building).toMatchObject({ settings: 'Table.xml', buildKarma: 750 });
		// Back to a ruleset without that file: the stock settings of the build method.
		expect(relinkCharacter(building, house, plain).character.settings).toBe('default.xml');

		const priority = runner({ buildMethod: 'Priority', settings: '223A' });
		expect(relinkCharacter(priority, plain, house).character.settings).toBe('223A');
		const played = runner({ buildMethod: 'Priority', settings: '223a', created: true });
		expect(relinkCharacter(played, plain, house).character).toMatchObject({
			settings: 'Table.xml',
			buildKarma: played.buildKarma
		});
	});

	it('lists items from books the ruleset has turned off', () => {
		const books = ['SR5', 'RG'].map((code) => ({ id: code, name: code, code }));
		const gears = [
			record('g1', 'Medkit', { source: 'SR5' }),
			record('g2', 'Homebrew', { source: 'RG' })
		];
		const files = { 'gear.xml': { gears } };
		expect(itemsFromOffBooks(doc, rulesOf(files, { books, enabledBooks: ['SR5'] }))).toEqual({
			RG: ['Homebrew']
		});
		expect(itemsFromOffBooks(doc, rulesOf(files, { books }))).toEqual({});
	});
});

const ROOT = resolve(import.meta.dirname, '../../../.fixtures');
const have = existsSync(join(ROOT, 'characters')) && existsSync(join(ROOT, 'data'));

describe.skipIf(!have)('sample characters (run pnpm fixtures)', () => {
	const load = () => {
		const base: Record<string, string> = {};
		for (const f of readdirSync(join(ROOT, 'data')))
			if (f.endsWith('.xml')) base[f] = readFileSync(join(ROOT, 'data', f), 'utf8');
		return new RulesIndex(compileRuleset({ base }).bundle);
	};
	/** The rules without any record the character uses. */
	const without = (rules: RulesIndex, doc: Character) => {
		const used = new Set<DataRecord>();
		visitItems(doc, (kind, it) => {
			const r = recordFor(rules, kind, it);
			if (r) used.add(r);
		});
		const files = Object.fromEntries(
			Object.entries(rules.bundle.files).map(([file, sections]) => [
				file,
				Object.fromEntries(
					Object.entries(sections).map(([name, all]) => [name, all.filter((r) => !used.has(r))])
				)
			])
		);
		return new RulesIndex({ ...rules.bundle, files });
	};

	it.each(['Barrett', 'Miko', 'Munin_Career', 'Soma'])(
		'%s keeps its numbers in a ruleset with none of its items, and after coming back',
		(name) => {
			const rules = load();
			const bytes = new Uint8Array(readFileSync(join(ROOT, 'characters', `${name}.chum5`)));
			const { character } = importChum5(bytes, { rules });
			const sheet = (doc: Character, r: RulesIndex) => {
				const { improvements } = collectImprovements(doc, r);
				const s = buildSheet(doc, { rules: r, improvements });
				return {
					essence: s.essence,
					derived: s.derived,
					attributes: [...s.attributes, ...s.specialAttributes].map((a) => a.totalValue),
					skills: s.skills.map((k) => [k.name, k.pool]),
					weapons: s.weapons.map((w) => [w.name, w.pool, w.damage]),
					lifestyles: s.lifestyles.map((l) => l.cost)
				};
			};
			const before = sheet(character, rules);
			const bare = without(rules, character);
			const moved = relinkCharacter(character, rules, bare);
			expect(moved.unmatched.length).toBeGreaterThan(20);
			expect(sheet(moved.character, bare)).toEqual(before);
			const back = relinkCharacter(moved.character, bare, rules);
			expect(sheet(back.character, rules)).toEqual(before);
			expect(back.unmatched).toEqual(unmatchedItems(character, rules));
		}
	);
});
