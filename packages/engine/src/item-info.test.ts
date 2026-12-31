// SPDX-License-Identifier: GPL-3.0-or-later
import { RulesIndex, toNodeJson } from '@chummer/data';
import { parseXml, rootOf } from '@chummer/xml';
import { describe, expect, it } from 'vitest';
import { character, newCharacter } from './character.ts';
import {
	characterItemInfo,
	drugDuration,
	effectSummary,
	kindOfSection,
	recordInfo
} from './item-info.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

const xml = (s: string) => toNodeJson(rootOf(parseXml(s)));

it('reads the durations of drugs', () => {
	expect(drugDuration('{D6}*600')).toBe('1D6 x 10 minutes');
	expect(drugDuration('{BOD}*3')).toBe('Body combat turns');
	expect(drugDuration('86400')).toBe('1 day');
	expect(drugDuration('(30-{BOD})*60')).toBe('30 - Body minutes');
	expect(drugDuration('(((12-{BOD}) >= 2)*(12-{BOD}) + ((12-{BOD}) < 2)*2)*3600')).toBe(
		'12 - Body hours (at least 2)'
	);
	expect(drugDuration('')).toBeUndefined();
	expect(drugDuration('0')).toBeUndefined();
	expect(drugDuration('7')).toBe('7 seconds');
});

it('names the fields each kind of record is read by', () => {
	const stats = (kind: Parameters<typeof recordInfo>[1], s: string) =>
		Object.fromEntries(recordInfo(xml(s), kind).stats.map((x) => [x.label, x.value]));
	expect(
		stats('complexForm', '<c><target>Device</target><duration>S</duration><fv>L+0</fv></c>')
	).toEqual({ Target: 'Device', Duration: 'Sustained', Fading: 'Level' });
	expect(
		stats('critterPower', '<c><type>P</type><action>Auto</action><range>LOS</range></c>')
	).toEqual({ Type: 'Physical', Action: 'Auto', Range: 'Line of sight' });
	expect(stats('power', '<c><points>0.5</points><action>Free</action></c>')).toEqual({
		Activation: 'Free',
		'Power points': '0.5'
	});
	expect(stats('accessory', '<c><mount>Top/Under</mount><rc>2</rc></c>')).toEqual({
		Mount: 'Top or Under',
		'Recoil compensation': '2'
	});
	expect(stats('weapon', '<c><damage>({STR}+2)P</damage><ap>-</ap></c>')).toEqual({
		Damage: '(STR+2)P'
	});
	expect(stats('armorMod', '<c><armor>+2</armor></c>')).toEqual({ Armor: '+2' });
	expect(stats('gear', '<c><armor>2</armor></c>')).toEqual({});
	expect(recordInfo(undefined, 'gear')).toEqual({ effects: [], stats: [], texts: [] });
	expect(kindOfSection('spells.xml', 'spells')).toBe('spell');
	expect(kindOfSection('gear.xml', 'gears')).toBeUndefined();
});

describe.skipIf(!haveCharacters)('Chummer data', () => {
	const rules = new RulesIndex(
		haveCharacters ? dataBundle() : { format: 1, books: [], enabledBooks: [], files: {} }
	);

	it('spells out a spell, a drug and a mentor', () => {
		const fireball = rules.find('spell', '', 'Fireball')!;
		expect(recordInfo(fireball.node, 'spell').stats).toEqual([
			{ label: 'Category', value: 'Combat' },
			{ label: 'Type', value: 'Physical' },
			{ label: 'Range', value: 'Line of sight (area)' },
			{ label: 'Damage', value: 'Physical (fire)' },
			{ label: 'Duration', value: 'Instant' },
			{ label: 'Drain', value: 'Force - 1' },
			{ label: 'Descriptors', value: 'Indirect, Elemental, Area' }
		]);
		const jazz = recordInfo(rules.find('drug', '', 'Jazz')!.node, 'drug');
		expect(jazz.effects).toEqual(['+1 Reaction', '+1 Physical limit', '+2 Initiative Dice']);
		expect(jazz.stats).toContainEqual({ label: 'Starts', value: 'Immediately' });
		expect(jazz.stats).toContainEqual({ label: 'Lasts', value: '1D6 x 10 minutes' });
		const cat = recordInfo(rules.find('mentorSpirit', '', 'Cat')!.node, 'mentorSpirit');
		expect(cat.texts.map((t) => t.label)).toEqual(['Advantage', 'Disadvantage']);
		expect(effectSummary(rules.find('quality', '', 'Catlike')!, 'quality', rules)).toBe(
			'+2 dice on Sneaking'
		);
	});

	it('covers the items of a character, with what is fitted to them', () => {
		const item = (id: string, name: string, more = {}) => ({ id, name, ...more });
		const mentor = rules.find('mentorSpirit', '', 'Cat')!;
		const doc = character.parse({
			...newCharacter({ buildMethod: 'Karma', metatype: { name: 'Human', category: 'Metahuman' } }),
			qualities: [item('q', 'Catlike')],
			spells: [item('s', 'Fireball')],
			powers: [item('p', 'Improved Reflexes', { rating: 2 })],
			complexForms: [item('cf', 'Cleaner')],
			critterPowers: [item('cp', 'Fear')],
			metamagics: [item('mm', 'Centering')],
			armor: [
				item('a', 'Armor Jacket', {
					mods: [item('am', 'Fire Resistance', { rating: 4 })],
					gear: [item('ag', 'Medkit', { rating: 3 })]
				})
			],
			weapons: [item('w', 'Ares Predator V', { accessories: [item('wa', 'Silencer/Suppressor')] })],
			cyberware: [
				item('b', 'Bone Density Augmentation', { kind: 'Bioware', rating: 2 }),
				item('c', 'Cybereyes Basic System', {
					rating: 2,
					children: [item('cc', 'Vision Enhancement', { rating: 2 })]
				})
			],
			gear: [item('g', 'Something homemade'), item('gd', 'Jazz')],
			vehicles: [
				item('v', 'Ford Americar', {
					mods: [item('vm', 'Handling Enhancement', { rating: 1 })],
					weaponMounts: [item('vw', 'Standard')]
				})
			],
			mentorSpirits: [
				item('m', 'Cat', { sourceId: mentor.id, choices: { choice1: '+2 dice on Sneaking Tests' } })
			],
			tradition: { name: 'Hermetic' }
		});
		doc.vehicles[0]!.weaponMounts[0]!.weapons = [{ ...doc.weapons[0]!, id: 'vg', accessories: [] }];
		const info = characterItemInfo(doc, rules, {
			critterPowers: [
				{ id: 'cp', name: 'Fear', rating: 0 },
				{ id: 'granted-0-Infection', name: 'Infection', rating: 0 }
			]
		});
		expect(Object.keys(info).sort()).toEqual(
			[
				...['q', 's', 'p', 'cf', 'cp', 'mm', 'a', 'am', 'ag', 'w', 'wa', 'b', 'c', 'cc', 'g', 'gd'],
				...['v', 'vm', 'vw', 'vg', 'mentor', 'tradition', 'granted-0-Infection']
			].sort()
		);
		expect(info.b).toMatchObject({
			effects: [
				'+2 dice to resist damage',
				'+1 damage on unarmed attacks',
				'Unarmed attacks do Physical damage'
			],
			record: { file: 'bioware.xml', id: 'b04871a1-6b7b-4a78-89fc-af8ec69bdd3d' },
			book: 'Shadowrun 5th Edition',
			source: 'SR5',
			page: '459'
		});
		expect(info.p!.effects).toContain('+2 Reaction');
		expect(info.a!.parts).toEqual(['am', 'ag']);
		expect(info.am!.effects).toEqual(['+4 Armor against fire']);
		expect(info.w!.parts).toEqual(['wa']);
		expect(info.v!.parts).toEqual(['vm', 'vw']);
		// The choice taken with the mentor counts as well.
		expect(info.mentor!.effects).toContain('+2 dice on Sneaking');
		// Bought as gear, and described by its record in drugs.xml.
		expect(info.gd!.effects).toContain('+2 Initiative Dice');
		expect(info.gd!.record?.file).toBe('gear.xml');
		// Not in the data: there is nothing to tell, and no record to describe.
		expect(info.g).toEqual({ name: 'Something homemade', effects: [], stats: [], texts: [] });
	});
});
