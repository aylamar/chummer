// SPDX-License-Identifier: GPL-3.0-or-later
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { RollRequest } from '#lib/components/sheet/dice-context.ts';
import { halvesFirst, situational, withQualities } from './quality-penalties.ts';

const QUALITIES = resolve(import.meta.dirname, '../../../../../.fixtures/data/qualities.xml');

const q = (name: string, extra?: string) => ({ name, extra });
const roll = (label: string, ...parts: string[]): RollRequest => ({
	dice: 8,
	label,
	parts: parts.map((p) => ({ label: p, value: 4 }))
});
const offered = (r: RollRequest, ...qualities: { name: string; extra?: string }[]) =>
	(withQualities(r, qualities).presets ?? []).map((p) => `${p.name} ${p.dice}`);

const sneaking = roll('Sneaking', 'Rating', 'AGI');
const hacking = roll('Hack on the Fly', 'Logic', 'Hacking');
const con: RollRequest = { ...roll('Con', 'Rating', 'CHA'), limit: 'Social' };
const pistol: RollRequest = {
	...roll('Ares Predator V', 'Pistols'),
	attack: { damage: '8P', ap: '-1', type: 'Ranged' }
};
const soak: RollRequest = {
	...roll('Damage resistance', 'BOD', 'Armor'),
	incoming: { armor: 9, knockdown: 5 }
};

describe('qualities that cost dice at times', () => {
	it('offers an allergy for Physical tests, or for all of them when it is bad', () => {
		const mild = q('Allergy (Common, Mild)', 'Sunlight');
		expect(offered(sneaking, mild)).toEqual(['Allergic reaction (Sunlight) -2']);
		expect(offered(pistol, mild)).toEqual(['Allergic reaction (Sunlight) -2']);
		expect(offered(roll('Agility', 'Points'), mild)).toHaveLength(1);
		// One Physical attribute among others makes it a Physical test.
		expect(offered(roll('Defense', 'REA', 'INT'), mild)).toHaveLength(1);
		expect(offered(hacking, mild)).toEqual([]);
		expect(offered(con, q('Allergy (Uncommon, Moderate)'))).toEqual([]);
		expect(offered(sneaking, q('Allergy (Uncommon, Moderate)'))).toEqual(['Allergic reaction -4']);
		expect(offered(hacking, q('Allergy (Common, Severe)'))).toEqual(['Allergic reaction -4']);
		expect(offered(con, q('Allergy (Common, Extreme)'))).toEqual(['Allergic reaction -6']);
	});

	it('takes dice off resisting an attack with the allergen', () => {
		const dice = (degree: string) => offered(soak, q(`Allergy (Uncommon, ${degree})`, 'Silver'))[1];
		expect(['Mild', 'Moderate', 'Severe', 'Extreme'].map(dice)).toEqual(
			[-1, -2, -3, -4].map((n) => `Hit by your allergen (Silver) ${n}`)
		);
	});

	it('takes 2 dice for each level of prejudice off Social tests', () => {
		const dice = (degree: string) => offered(con, q(`Prejudiced (Common, ${degree})`, 'Elves'));
		expect(['Biased', 'Outspoken', 'Radical'].flatMap(dice)).toEqual(
			[-2, -4, -6].map((n) => `Your prejudice (Elves) ${n}`)
		);
		expect(offered(sneaking, q('Prejudiced (Specific, Radical)'))).toEqual([]);
		expect(offered(pistol, q('Prejudiced (Specific, Radical)'))).toEqual([]);
	});

	it('offers Unsteady Hands with Agility, and Simsense Vertigo for what the character does', () => {
		const hands = q('Unsteady Hands');
		const vertigo = q('Simsense Vertigo');
		const dizzy = 'Simsense Vertigo (AR, VR, smartlink) -2';
		expect(offered(sneaking, hands)).toEqual(['Unsteady Hands -2']);
		expect(offered(pistol, hands, vertigo)).toEqual(['Unsteady Hands -2', dizzy]);
		expect(offered(hacking, hands, vertigo)).toEqual([dizzy]);
		expect(offered(soak, hands, vertigo)).toEqual([]);
		const drain = { ...roll('Drain', 'WIL', 'CHA'), resist: { what: 'Drain', value: 4 } };
		expect(offered(drain, vertigo)).toEqual([]);
		// Gunnery goes with Logic from afar, and a drone's Pilot has steady hands.
		const gunnery = (part: string) => ({ ...pistol, parts: [{ label: part, value: 6 }] });
		expect(offered(gunnery('Gunnery + AGI'), hands)).toHaveLength(1);
		expect(offered(gunnery('Gunnery + LOG'), hands)).toEqual([]);
		expect(offered(gunnery('Pilot'), hands, vertigo)).toEqual([]);
	});

	it('offers all of them for dice that say nothing, keeping what the test has', () => {
		const all = [
			q('Allergy (Common, Mild)', 'Soy'),
			q('Allergy (Uncommon, Moderate)', 'Soy'),
			q('Prejudiced (Common, Biased)'),
			q('Simsense Vertigo'),
			q('Unsteady Hands'),
			q('Bilingual')
		];
		const presets = [{ name: 'Suppressed', dice: -1 }];
		const list = offered({ dice: 1, label: '', presets }, ...all);
		expect(list).toEqual([
			'Allergic reaction (Soy) -4',
			'Your prejudice -2',
			'Simsense Vertigo (AR, VR, smartlink) -2',
			'Unsteady Hands -2',
			'Suppressed -1'
		]);
		// The worse of two counts, in whichever order they come.
		expect(offered({ dice: 1, label: '', presets }, ...[...all].reverse())).toContain(list[0]);
		expect(offered({ ...sneaking, notOwn: true }, ...all)).toEqual([]);
		expect(situational(all).map((x) => x.name)).not.toContain('Bilingual');
	});

	it('halves initiative for Combat Paralysis and warns on Composure', () => {
		const frozen = [q('Combat Paralysis')];
		const initiative: RollRequest = { dice: 1, label: 'Initiative', initiative: 9 };
		expect(withQualities(initiative, frozen).halves).toBe('Combat Paralysis');
		expect(withQualities(initiative, [q('Unsteady Hands')])).toEqual(initiative);
		const composure = roll('Composure', 'CHA', 'WIL');
		const { note } = withQualities(composure, frozen);
		expect(note).toMatch(/^Combat Paralysis: the threshold is 1 higher/);
		expect(withQualities({ ...composure, note: 'Stay.' }, frozen).note).toBe(`Stay. ${note}`);
		expect(withQualities(composure, [q('Unsteady Hands')])).toEqual(composure);
		expect(withQualities(sneaking, frozen)).toEqual(sneaking);
		expect(halvesFirst([{ ...frozen[0], suppressedBy: 'Chill' }])).toBe(false);
	});

	// Run `pnpm fixtures` for this.
	it.skipIf(!existsSync(QUALITIES))('knows every one in the data', () => {
		const names = [...readFileSync(QUALITIES, 'utf8').matchAll(/<name>(.*?)<\/name>/g)]
			.map((m) => m[1])
			.filter((n) => /^(Allergy|Prejudiced|Simsense Vertigo|Unsteady Hands|Combat Paral)/.test(n));
		expect(names).toHaveLength(17);
		expect(situational(names.map((n) => q(n)))).toHaveLength(17);
	});
});
