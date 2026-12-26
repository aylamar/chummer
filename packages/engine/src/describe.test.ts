// SPDX-License-Identifier: GPL-3.0-or-later
import { RulesIndex, toNodeJson, type ItemKind, type XmlNodeJson } from '@chummer/data';
import { parseXml, rootOf } from '@chummer/xml';
import { describe, expect, it } from 'vitest';
import {
	canDescribe,
	conditionText,
	describeBonus,
	describeEffects,
	describeWeaponBonus,
	type DescribeOptions
} from './describe.ts';
import { namesFrom, recordInfo } from './item-info.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

const xml = (s: string): XmlNodeJson => toNodeJson(rootOf(parseXml(s)));
const bonus = (s: string, o?: DescribeOptions) => describeBonus(xml(`<bonus>${s}</bonus>`), o);

describe('values', () => {
	it('uses the rating, lists every rating without one, or names it', () => {
		const armor = '<armor>Rating</armor>';
		expect(bonus(armor, { rating: 3 })).toEqual(['+3 Armor']);
		expect(bonus(armor, { maxRating: 3 })).toEqual(['+1/2/3 Armor']);
		expect(bonus(armor, { maxRating: 12 })).toEqual(['+Rating Armor']);
		expect(bonus('<armor>-Rating</armor>')).toEqual(['-Rating Armor']);
		expect(bonus('<armor>Rating * 2</armor>')).toEqual(['+(Rating * 2) Armor']);
		expect(bonus('<initiative>FixedValues(3,6,9)</initiative>', { rating: 2 })).toEqual([
			'+6 Initiative'
		]);
		expect(bonus('<armor>Rating - 2</armor>', { maxRating: 3 })).toEqual(['-1/+0/+1 Armor']);
	});
	it('leaves out bonuses of nothing and says die for one', () => {
		expect(bonus('<unarmeddv>Rating-1</unarmeddv>', { rating: 1 })).toEqual([]);
		expect(bonus('<memory>1</memory>')).toEqual(['+1 die on Memory tests']);
		expect(bonus('<memory>-2</memory>')).toEqual(['-2 dice on Memory tests']);
	});
	it('names attributes a value depends on', () => {
		expect(bonus('<armor>{MAG}</armor>')).toEqual(['+Magic Armor']);
	});
});

describe('lines', () => {
	it('joins lines that differ in one name', () => {
		const skill = (n: string) => `<specificskill><name>${n}</name><bonus>2</bonus></specificskill>`;
		expect(bonus(skill('Con') + skill('Sneaking') + skill('Con'))).toEqual([
			'+2 dice on Con, Sneaking'
		]);
	});
	it('drops the list of ways in when it covers them all', () => {
		const ways = ['contact', 'ingestion', 'inhalation', 'injection'];
		const all = ways.map((w) => `<toxin${w}resist>1</toxin${w}resist>`);
		expect(bonus(all.join(''))).toEqual(['+1 die to resist toxins']);
		expect(bonus(all.slice(0, 2).join(''))).toEqual([
			'+1 die to resist toxins (contact, ingestion)'
		]);
	});
	it('does not guess at tags it does not know', () => {
		expect(bonus('<somethingnew>4</somethingnew>')).toEqual([]);
		expect(canDescribe('somethingnew')).toBe(false);
	});
	it('fills in the stored choice', () => {
		const pick = '<selectskill skillcategory="Combat Active"><val>1</val></selectskill>';
		expect(bonus(pick)).toEqual(['+1 die on one Combat Active skill of your choice']);
		expect(bonus(pick, { extra: 'Pistols' })).toEqual(['+1 die on Pistols']);
		const attributes =
			'<selectattributes><selectattribute><attribute>BOD</attribute><val>1</val></selectattribute><selectattribute><attribute>WIL</attribute><attribute>LOG</attribute><val>1</val></selectattribute></selectattributes>';
		expect(bonus(attributes, { extra: 'BOD, LOG' })).toEqual(['+1 Body', '+1 Logic']);
		expect(bonus(attributes)[1]).toBe('+1 Willpower or Logic (your choice)');
		expect(bonus('<selectattribute><val>1</val></selectattribute>', { extra: 'AGI' })).toEqual([
			'+1 Agility'
		]);
	});
});

it('puts conditions in words', () => {
	expect(conditionText('LimitCondition_Visible')).toBe('must be visible');
	expect(conditionText('LimitCondition_SomeCustomThing')).toBe('some custom thing');
	expect(conditionText('/character/created')).toBe('in career mode');
	expect(conditionText('/character/created = false')).toBe('at creation');
	expect(conditionText('Not against IC')).toBe('Not against IC');
	expect(conditionText('not(/spell/other)')).toBe('');
	expect(conditionText(undefined)).toBe('');
});

it('describes tags few records use', () => {
	const cases: [string, string][] = [
		[
			'<cyberseeker>BOX</cyberseeker>',
			'-3 Physical condition monitor boxes for every 2 cyberlimbs (up to -6)'
		],
		['<essencepenaltyt100>-50</essencepenaltyt100>', '-0.5 Essence'],
		[
			'<sprintbonus><category>Ground</category><val>100</val></sprintbonus>',
			'+1 m for each sprinting hit, on the ground'
		],
		[
			'<conditionmonitor><thresholdoffset>-1</thresholdoffset></conditionmonitor>',
			'Wound penalties start 1 box of damage earlier'
		],
		['<lifestylecost lifestyle="Low">20</lifestylecost>', '+20% Low lifestyle cost'],
		['<freespells attribute="MAG" limit="half,touchonly" />', 'Free touch spells: half your Magic'],
		['<seats>+Seats * 0.5</seats>', '+50% seats'],
		['<handling>+1</handling>', '+1 Handling'],
		['<pilot>4</pilot>', 'Pilot becomes 4'],
		[
			'<weaponcategoryap><name>Blades</name><value>-1</value></weaponcategoryap>',
			'-1 AP with Blades'
		],
		[
			'<swapskillattribute><limittoskill>Etiquette</limittoskill><attribute>INT</attribute></swapskillattribute>',
			'Etiquette uses Intuition'
		],
		[
			'<movementreplace><category>Fly</category><speed>sprint</speed><val>500</val></movementreplace>',
			'Sprinting flying: 5 m for each hit'
		],
		[
			'<knowledgeskillkarmacostmin><val>1</val><max>5</max></knowledgeskillkarmacostmin>',
			'+1 to the least Karma per level of knowledge skills, up to rating 5'
		],
		[
			'<focusbindingkarmamultiplier><name>Qi Focus</name><val>2</val></focusbindingkarmamultiplier>',
			'Binding a Qi Focus costs 2 x the usual Karma'
		],
		[
			'<newspellkarmacostmultiplier type="Spells">50</newspellkarmacostmultiplier>',
			'Learning spells costs 50% of the usual Karma'
		]
	];
	for (const [tag, text] of cases) expect(bonus(tag), tag).toEqual([text]);
});

it('says when each block of a record applies', () => {
	const node = xml(`<cyberware><bonus><armor>1</armor><memory>1</memory></bonus>
		<pairbonus><armor>2</armor></pairbonus>
		<wirelessbonus mode="replace"><armor>1</armor><memory>3</memory></wirelessbonus></cyberware>`);
	expect(describeEffects(node)).toEqual([
		'+1 Armor',
		'+1 die on Memory tests',
		'With a pair: +2 Armor',
		'Wireless on: +3 dice on Memory tests'
	]);
	expect(describeEffects(undefined)).toEqual([]);
	expect(
		describeWeaponBonus(
			xml('<weaponbonus><damage>1</damage><damagetype>S(e)</damagetype><ap>-5</ap></weaponbonus>')
		)
	).toEqual(['+1 damage', 'Damage type becomes S(e)', '-5 AP']);
});

describe.skipIf(!haveCharacters)('Chummer data', () => {
	const rules = new RulesIndex(
		haveCharacters ? dataBundle() : { format: 1, books: [], enabledBooks: [], files: {} }
	);
	const effects = (kind: ItemKind, name: string, o: DescribeOptions = {}) =>
		recordInfo(rules.find(kind, '', name)?.node, kind, { ...namesFrom(rules), ...o }).effects;

	it('describes well-known items', () => {
		expect(effects('bioware', 'Bone Density Augmentation', { rating: 3 })).toEqual([
			'+3 dice to resist damage',
			'+2 damage on unarmed attacks',
			'Unarmed attacks do Physical damage'
		]);
		expect(effects('cyberware', 'Wired Reflexes', { rating: 2 })).toEqual([
			'Turns off the quality Lightning Reflexes',
			'+2 Initiative Dice',
			'+2 Reaction'
		]);
		expect(effects('quality', 'Catlike')).toEqual(['+2 dice on Sneaking']);
		expect(effects('quality', 'High Pain Tolerance')).toEqual([
			'Ignore 1 box of damage before wound penalties start'
		]);
		expect(effects('gear', 'Ammo: APDS')).toEqual(['Loaded: -4 AP']);
		// Chummer has no bonus for these, so there is nothing to say.
		expect(effects('bioware', 'Adrenaline Pump')).toEqual([]);
		expect(effects('quality', 'Guts')).toEqual([]);
	});

	it('knows nearly every bonus tag and leaves no code in the text', () => {
		// Switches with rules text of their own that Chummer only keeps a note of.
		const unknown = new Set([
			'uneducated',
			'fame',
			'mademan',
			'excon',
			'burnoutsway',
			'cyberadeptdaemon'
		]);
		const missing = new Set<string>();
		const odd: string[] = [];
		const names = namesFrom(rules);
		for (const sections of Object.values(rules.bundle.files))
			for (const records of Object.values(sections))
				for (const r of records) {
					for (const block of r.node.c ?? [])
						if (/^(wireless|pair|wirelesspair|firstlevel)?bonus$/.test(block.n))
							for (const t of block.c ?? [])
								if (!canDescribe(t.n) && !unknown.has(t.n)) missing.add(t.n);
					for (const line of describeEffects(r.node, names))
						if (/undefined|NaN|[{}]|%[^ ]|\(\)| {2}|LimitCondition/.test(line))
							odd.push(`${r.name}: ${line}`);
				}
		expect([...missing]).toEqual([]);
		expect(odd).toEqual([]);
	});
});
