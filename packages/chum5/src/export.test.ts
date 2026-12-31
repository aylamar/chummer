// SPDX-License-Identifier: GPL-3.0-or-later
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compileRuleset, textOf } from '@chummer/data';
import {
	allGear as allGearOf,
	buildSheet,
	applyCommand,
	balances,
	collectImprovements,
	newCharacter,
	type Character
} from '@chummer/engine';
import { randomCharacter } from '@chummer/engine/testing';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { exportChum5, serializeXml } from './export.ts';
import { importChum5 } from './import.ts';
import { itemIds, mergeImprovements } from './improvements.ts';
import { RulesIndex } from './link.ts';

const ROOT = resolve(import.meta.dirname, '../../../.fixtures');
const CHARACTERS = join(ROOT, 'characters');
const DATA = join(ROOT, 'data');
const have = existsSync(CHARACTERS) && existsSync(DATA);

describe('serializeXml', () => {
	it('escapes text and attributes and drops characters XML cannot hold', () => {
		expect(
			serializeXml({
				n: 'a',
				c: [
					{ n: 'b', t: 'x < y & "z"\u0001' },
					{ n: 'c', a: { k: '1"2' }, t: '' }
				]
			})
		).toBe(
			'<?xml version="1.0" encoding="utf-8"?>\n<a>\n  <b>x &lt; y &amp; &quot;z&quot;</b>\n  <c k="1&quot;2" />\n</a>\n'
		);
	});
});

/**
 * The document without what an export changes: saved XML of unknown items, zero skills, and
 * categories, which the export fills in from the rules data for Chummer.
 */
function normalise(doc: Character) {
	const strip = (v: unknown): unknown => {
		if (Array.isArray(v)) return v.map(strip);
		if (v && typeof v === 'object')
			return Object.fromEntries(
				Object.entries(v)
					.filter(([k, x]) => k !== 'snapshot' && k !== 'category' && x !== undefined)
					.map(([k, x]) => [k, strip(x)])
			);
		return v;
	};
	const out = strip(doc) as Character;
	// Chummer needs every attribute; the export writes the ones a file left out as 0.
	out.attributes = Object.fromEntries(
		Object.entries(out.attributes).filter(([, a]) => a.base || a.karma)
	);
	// Knowledge skills made here may have ids that aren't GUIDs; the export gives them one.
	out.knowledgeSkills = out.knowledgeSkills.map((k) => ({ ...k, id: '' }));
	out.skills = out.skills
		.filter((s) => s.base || s.karma || s.specializations.length)
		.sort((a, b) => a.name.localeCompare(b.name));
	return out;
}

describe.skipIf(!have)('exportChum5', () => {
	const base: Record<string, string> = {};
	if (have)
		for (const f of readdirSync(DATA))
			if (f.endsWith('.xml')) base[f] = readFileSync(join(DATA, f), 'utf8');
	const rules = have ? new RulesIndex(compileRuleset({ base }).bundle) : undefined;
	const files = have ? readdirSync(CHARACTERS).filter((f) => f.endsWith('.chum5')) : [];

	it.each(files)('exports %s so it imports back the same', (file) => {
		let n = 0;
		const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
		const first = importChum5(new Uint8Array(readFileSync(join(CHARACTERS, file))), {
			rules,
			newId
		});
		const xml = exportChum5(first.character, {
			rules: rules!,
			improvements: first.savedImprovements,
			karma: 12,
			nuyen: 3456.5,
			newId,
			mugshots: first.mugshots
		});
		const again = importChum5(xml, { rules, newId });
		expect(again.mugshots).toEqual(first.mugshots);
		expect(again.report.appVersion).toBe('5.255.949');
		expect(again.report.warnings.filter((w) => w.startsWith('Read '))).toEqual([]);
		// Traditions saved without a drain get the tradition's own drain written for Chummer.
		if (first.character.tradition && !first.character.tradition.drain)
			delete again.character.tradition?.drain;
		expect(normalise(again.character)).toEqual(normalise(first.character));
		expect(again.savedImprovements.length).toBe(
			first.savedImprovements.filter((i) => !i.custom).length +
				first.character.customImprovements.length
		);
	});

	it('writes the fields Chummer loads, as Chummer saves them (BLUE.chum5)', () => {
		// Each of these was lost when Chummer loaded an export (the oracle's round trip).
		const first = importChum5(new Uint8Array(readFileSync(join(CHARACTERS, 'BLUE.chum5'))), {
			rules
		});
		const xml = exportChum5(first.character, {
			rules: rules!,
			improvements: first.savedImprovements,
			karma: 0,
			nuyen: 0
		});
		const section = (tag: string) => xml.slice(xml.indexOf(`<${tag}>`), xml.indexOf(`</${tag}>`));
		// SkillsSection.Load reads knowledge skills from <knoskills> only.
		expect(section('knoskills')).toContain('<name>Area Knowledge: Seattle</name>');
		expect(section('skills')).not.toContain('Area Knowledge: Seattle');
		// Cyberware.Load reads the maximum rating from <maxrating>, not the record's <rating>.
		expect(xml).toMatch(
			/<name>Customized Agility<\/name>[\s\S]*?<rating>7<\/rating>[\s\S]*?<maxrating>\{AGIMaximum\}<\/maxrating>/
		);
		// Quality.Load reads its karma from <bp>; Character.Load the priority's nuyen.
		expect(xml).toMatch(/<bp>-15<\/bp>/);
		expect(xml).toContain('<startingnuyen>450000</startingnuyen>');
		// The claws keep the cyberware they belong to; the chainsaw its gear's cost of 0.
		expect(xml).toMatch(
			/<name>Retractable Climbing Claws<\/name>[\s\S]*?<cyberware>True<\/cyberware>/
		);
		expect(xml).toMatch(
			/<name>Monofilament Chainsaw<\/name>(?:(?!<\/weapon>)[\s\S])*<cost>0<\/cost>/
		);
	});

	it('writes the free powers of a mentor spirit and a qi focus as Chummer does', () => {
		const item = { sourceId: '', equipped: true };
		const doc = newCharacter({
			buildMethod: 'Priority',
			metatype: { sourceId: '', name: 'Human' },
			adept: true,
			magEnabled: true,
			attributes: { MAG: { base: 4, karma: 0 } },
			mentorSpirits: [
				{
					...item,
					id: '10000000-0000-4000-8000-000000000001',
					name: 'Dog',
					choices: {
						choice1: 'Adept: 2 free Improved Sense powers',
						extra1: 'Smell, Hearing'
					}
				}
			],
			gear: [
				{
					...item,
					id: '10000000-0000-4000-8000-000000000002',
					name: 'Qi Focus',
					category: 'Foci',
					rating: 4,
					bonded: true,
					extra: 'Mystic Armor'
				}
			]
		});
		const { improvements } = collectImprovements(doc, rules!);
		const xml = exportChum5(doc, { rules: rules!, improvements, karma: 0, nuyen: 0 });
		expect(xml).not.toContain('-power-');
		const again = importChum5(xml, { rules });
		const { powers } = again.character;
		expect(powers.map((p) => [p.name, p.extra ?? '', p.rating])).toEqual([
			['Improved Sense', 'Smell', 0],
			['Improved Sense', 'Hearing', 0],
			['Mystic Armor', '', 0]
		]);
		const armor = again.savedImprovements.find((i) => i.source === 'Power' && i.type === 'Armor');
		expect(armor?.sourceName).toBe(powers[2]!.id);
		// Once they are back, the free levels go to those powers.
		const magic = (d: Character, list = collectImprovements(d, rules!).improvements) =>
			buildSheet(d, { rules: rules!, improvements: list }).magic!.powers.map((p) => p.rating);
		expect(magic(again.character)).toEqual(magic(doc));
	});

	it('exports random characters so they import back the same', () => {
		fc.assert(
			fc.property(fc.integer({ min: 1, max: 2 ** 31 - 1 }), (seed) => {
				let m = 0;
				const { doc } = randomCharacter(seed, rules!, {
					newId: () => `10000000-0000-4000-8000-${String(++m).padStart(12, '0')}`
				});
				let n = 0;
				const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
				const xml = exportChum5(doc, {
					rules: rules!,
					improvements: collectImprovements(doc, rules!).improvements,
					karma: 0,
					nuyen: 0,
					newId
				});
				const again = importChum5(xml, { rules, newId });
				expect(again.report.warnings.filter((w) => w.startsWith('Read '))).toEqual([]);
				// Traditions without a drain get the tradition's own drain written for Chummer, and
				// devices their attribute array's values (Gear.Create).
				if (doc.tradition && !doc.tradition.drain) delete again.character.tradition?.drain;
				const fresh = new Set(
					allGearOf(doc)
						.filter((g) => !g.matrixAttributes)
						.map((g) => g.id)
				);
				for (const g of allGearOf(again.character)) if (fresh.has(g.id)) delete g.matrixAttributes;
				// The special attributes' minimums the export works out come back as saved ones.
				for (const a of Object.values(again.character.attributes)) delete a?.metatypeMin;
				const want = normalise(doc);
				const got = normalise(again.character);
				// The powers that a mentor spirit or a qi focus gives are written for Chummer.
				got.powers = got.powers.filter((p) => p.rating > 0);
				// The export names the setting the engine built with, by id, and the Essence a new
				// magician or technomancer starts losing MAG or RES from (see the next test).
				want.settings = got.settings;
				want.essenceAtSpecialStart ??= got.essenceAtSpecialStart;
				expect(got, `seed ${seed}`).toEqual(want);
			}),
			// The first has a martial art from a quality, whose owner an export once lost, and the second
			// ware from a quality that costs nothing anyway.
			{ numRuns: Number(process.env.PROPERTY_RUNS ?? 20), examples: [[588887895], [701417416]] }
		);
	});

	it('keeps burned Edge through Chummer', () => {
		const first = importChum5(new Uint8Array(readFileSync(join(CHARACTERS, 'BLUE.chum5'))), {
			rules
		});
		const doc = { ...first.character, burnedEdge: 1 };
		const improvementsOf = (r: Pick<typeof first, 'character' | 'savedImprovements'>) =>
			mergeImprovements(
				r.savedImprovements,
				collectImprovements(r.character, rules!).improvements,
				r.character,
				itemIds(r.character)
			);
		const edge = (r: Parameters<typeof improvementsOf>[0]) =>
			buildSheet(r.character, { rules: rules!, improvements: improvementsOf(r) }).attributes.find(
				(a) => a.abbrev === 'EDG'
			)!.totalValue;
		const burned = { ...first, character: doc };
		expect(edge(burned)).toBe(edge(first) - 1);
		const xml = exportChum5(doc, {
			rules: rules!,
			improvements: improvementsOf(burned),
			karma: 0,
			nuyen: 0
		});
		expect(xml).toMatch(/<min>-1<\/min>(?:(?!<\/improvement>)[\s\S])*BurnedEdge/);
		const again = importChum5(xml, { rules });
		expect(again.character.burnedEdge).toBe(1);
		expect(again.savedImprovements.some((i) => i.source === 'BurnedEdge')).toBe(false);
		expect(edge(again)).toBe(edge(burned));
	});

	it('writes the Essence a new magician starts losing MAG from, as Chummer sets it', () => {
		let m = 0;
		const newId = () => `10000000-0000-4000-8000-${String(++m).padStart(12, '0')}`;
		const exported = (doc: Character) =>
			exportChum5(doc, {
				rules: rules!,
				improvements: collectImprovements(doc, rules!).improvements,
				karma: 0,
				nuyen: 0,
				newId
			});
		const doc = newCharacter({
			buildMethod: 'Karma',
			metatype: { sourceId: '', name: 'Human', category: 'Metahuman' },
			magEnabled: true
		});
		// Without it Chummer skips Essence loss altogether (RefreshEssenceLossImprovements).
		expect(exported(doc)).toContain('<essenceatspecialstart>6</essenceatspecialstart>');
		expect(exported({ ...doc, essenceAtSpecialStart: 5.5 })).toContain(
			'<essenceatspecialstart>5.5</essenceatspecialstart>'
		);
		expect(exported({ ...doc, magEnabled: false })).toContain('<essenceatspecialstart />');
	});

	it("writes the fields Chummer loads SCSi's Essence and cyberarm from", () => {
		const first = importChum5(new Uint8Array(readFileSync(join(CHARACTERS, 'SCSi.chum5'))), {
			rules
		});
		const xml = exportChum5(first.character, {
			rules: rules!,
			improvements: first.savedImprovements,
			karma: 0,
			nuyen: 0
		});
		// Character-level, beside <critter>: without it Chummer counts SCSi's 1 Essence of
		// prototype bioware again (0.07 Essence instead of 1.07).
		expect(xml).toMatch(
			/<critter>False<\/critter>\s*<prototypetranshuman>1<\/prototypetranshuman>/
		);
		// Cyberware.Create reads <modularmount>, <mountsto> and a bare <inheritattributes /> into
		// fields Save writes as these, and Load reads only them.
		expect(xml).toContain('<inheritattributes>True</inheritattributes>');
		expect(xml).toContain('<hasmodularmount>shoulder</hasmodularmount>');
		expect(xml).toContain('<plugsintomodularmount>shoulder</plugsintomodularmount>');
		expect(xml).not.toMatch(/<modularmount>|<mountsto>/);
		// Armor.Create saves an armor's own mods at no cost or capacity; ArmorMod.OwnCost charges
		// whatever <cost> says, so the Sleeping Tiger's Ruthenium Polymer Coating cost 15,000 again.
		const coating =
			/<armormod>(?:(?!<\/armormod>)[\s\S])*?<name>Ruthenium Polymer Coating<\/name>[\s\S]*?<\/armormod>/.exec(
				xml
			)?.[0];
		expect(coating).toContain('<cost>0</cost>');
		expect(coating).toContain('<armorcapacity>[0]</armorcapacity>');
		expect(coating).toContain('<maxrating>3</maxrating>');
		expect(coating).toContain('<included>True</included>');
	});

	it('writes what Chummer keeps from a save: special minimums, leftover nuyen and lifestyle multipliers', () => {
		const load = (file: string) => {
			const first = importChum5(new Uint8Array(readFileSync(join(CHARACTERS, file))), { rules });
			return {
				first,
				xml: exportChum5(first.character, {
					rules: rules!,
					improvements: first.savedImprovements,
					karma: 0,
					nuyen: 0
				})
			};
		};
		const minimum = (xml: string, name: string) =>
			new RegExp(`<name>${name}</name>\\s*<metatypemin>(\\d+)</metatypemin>`).exec(xml)?.[1];
		// Glessner, a magician, was saved with RES 0; the metatype's own minimum is 1.
		const glessner = load('Glessner.chum5');
		expect(glessner.first.character.attributes.RES?.metatypeMin).toBe(0);
		expect(minimum(glessner.xml, 'RES')).toBe('0');
		expect(minimum(glessner.xml, 'MAG')).toBe('6');
		// SCSi, in creation, has 55¥ left, which Chummer saves as Character.Nuyen.
		expect(load('SCSi.chum5').xml).toMatch(/<nuyen>55<\/nuyen>/);
		// BLUE's Extra Secure: +20% of the base cost, saved as <basemultiplier>.
		const secure =
			/<lifestylequality>(?:(?!<\/lifestylequality>)[\s\S])*?<name>Extra Secure<\/name>[\s\S]*?<\/lifestylequality>/.exec(
				load('BLUE.chum5').xml
			)?.[0];
		expect(secure).toContain('<basemultiplier>20</basemultiplier>');
		expect(secure).toContain('<lifestylequalitytype>Positive</lifestylequalitytype>');
		expect(secure).not.toContain('multiplierbaseonly');
	});

	it('keeps karma below zero, which training in a campaign can lead to', () => {
		const file = new Uint8Array(readFileSync(join(CHARACTERS, 'Munin_Career.chum5')));
		const { character: doc } = importChum5(file, { rules });
		const owed = { ...doc, expenses: doc.expenses.filter((e) => e.type === 'Nuyen') };
		owed.expenses.push({
			date: '2077-06-01T00:00:00',
			amount: -7,
			reason: 'Improve AGI',
			type: 'Karma',
			refund: false
		});
		const { karma } = balances(owed);
		expect(karma).toBe(-7);
		const xml = exportChum5(owed, { rules: rules!, improvements: [], karma, nuyen: 0 });
		// Port of Character.cs: Load reads it with TryGetInt32FieldQuickly, sign and all.
		expect(xml).toContain('<karma>-7</karma>\n  <');
		const back = importChum5(new TextEncoder().encode(xml), { rules }).character;
		expect(balances(back).karma).toBe(-7);
	});

	it('puts what the GM says about a contact of the campaign in its notes', () => {
		const doc = applyCommand(
			newCharacter({ buildMethod: 'Karma', metatype: { name: 'Human', category: 'Metahuman' } }),
			{ type: 'addContact', name: 'Mr. Kay', campaignContact: 'shared-1' },
			{ rules: rules!, newId: () => 'c1' }
		);
		doc.contacts[0]!.about = 'Pays on time.';
		const back = (contacts: Character['contacts']) => {
			const options = { rules: rules!, improvements: [], karma: 0, nuyen: 0 };
			const xml = exportChum5({ ...doc, contacts }, options);
			return importChum5(new TextEncoder().encode(xml), { rules }).character.contacts[0]!;
		};
		expect(back(doc.contacts).notes).toBe('Pays on time.');
		const noted = back([{ ...doc.contacts[0]!, notes: 'Owes me.' }]);
		expect(noted.notes).toBe('Pays on time.\n\nOwes me.');
		expect(noted.campaignContact).toBeUndefined();
	});

	it('writes the karma the metatype cost, which Chummer loads and never works out again', () => {
		const ork = newCharacter({
			buildMethod: 'Karma',
			metatype: { sourceId: '', name: 'Ork', category: 'Metahuman' }
		});
		const karma = Number(textOf(rules!.find('metatype', '', 'Ork')?.node, 'karma'));
		expect(karma).toBeGreaterThan(0);
		const xml = exportChum5(ork, { rules: rules!, improvements: [], karma: 0, nuyen: 0 });
		expect(xml).toContain(`<metatypebp>${karma}</metatypebp>`);
	});

	it('keeps which item added a quality, so it goes with the item', () => {
		const { character } = importChum5(
			new Uint8Array(readFileSync(join(CHARACTERS, 'Barrett.chum5'))),
			{ rules }
		);
		const proto = character.qualities.find((q) => q.name === 'Prototype Transhuman')!;
		const insomnia = character.qualities.find((q) => q.name === 'Insomnia (Basic)')!;
		expect(insomnia.addedBy).toBe(proto.id);
		const removed = applyCommand(
			character,
			{ type: 'removeItem', kind: 'quality', id: proto.id },
			{ rules: rules!, newId: () => 'x' }
		);
		expect(removed.qualities.some((q) => q.name === 'Insomnia (Basic)')).toBe(false);
	});
});
