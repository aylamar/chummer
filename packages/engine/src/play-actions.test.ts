// SPDX-License-Identifier: GPL-3.0-or-later
// The Play tab's list of actions, with the records of actions.xml.
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { newCharacter, type CharacterInput } from './character.ts';
import { collectImprovements } from './collect.ts';
import { lockedOf } from './play-actions.ts';
import { buildSheet } from './sheet.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

const attrs = (v: Record<string, number>) =>
	Object.fromEntries(Object.entries(v).map(([k, total]) => [k, { base: total - 1, karma: 0 }]));
const skill = (name: string, base: number, spec?: string, expertise = false) => ({
	sourceId: '',
	name,
	base,
	...(spec ? { specializations: [{ name: spec, expertise }] } : {})
});

describe.skipIf(!haveCharacters)('play actions, with the Chummer data', () => {
	const rules = new RulesIndex(dataBundle());
	const sheetOf = (doc: Partial<CharacterInput> = {}) => {
		const d = newCharacter({
			buildMethod: 'Priority',
			metatype: { name: 'Human', category: 'Metahuman' },
			magEnabled: true,
			attributes: {
				...attrs({ BOD: 2, AGI: 3, REA: 4, STR: 5, CHA: 3, INT: 4, LOG: 5, WIL: 6 }),
				MAG: { base: 4, karma: 0 }
			},
			skills: [
				skill('Etiquette', 2),
				skill('Gymnastics', 3),
				skill('Pilot Ground Craft', 4),
				skill('Assensing', 2),
				skill('Summoning', 3)
			],
			weapons: [{ id: 'k', name: 'Katana', equipped: true }],
			...doc
		} as CharacterInput);
		return buildSheet(d, { rules, improvements: collectImprovements(d, rules).improvements });
	};
	const mage = sheetOf();
	const act = (name: string, s = mage) => {
		const found = s.actions.find((a) => a.name === name);
		if (!found) throw new Error(`No action ${name}`);
		return found;
	};
	const rolls = (name: string, s = mage) =>
		act(name, s).rolls.map((r) => (r.name ? [r.name, r.pool] : r.pool));

	it('puts each action in the group a player looks in', () => {
		const groups: Record<string, string[]> = {};
		for (const a of mage.actions) (groups[a.group] ??= []).push(a.name);
		expect(groups.Edge).toEqual([
			'Blitz',
			'Close Call',
			"Dead Man's Trigger",
			'Finishing Move',
			'Lucky Cover',
			'Lucky Duck',
			'Lucky Move',
			'Miracle Shot',
			'Protecting the Principle',
			'Push the Limit',
			'Second Chance',
			'Seize the Initiative',
			'Sixth Sense'
		]);
		expect(groups.Vehicles).toEqual([
			'Catch-Up/Break Away',
			'Compensate for Noise',
			'Control Vehicle',
			'Cut-Off',
			'Fire Mounted or Vehicle Weapon',
			'Make Vehicle Test',
			'Ramming',
			'Rigger Jump In',
			'Stunt',
			'Use Sensors (Detect or Active Targeting) v. Living Beings',
			'Use Sensors (Detect or Active Targeting) v. Vehicles'
		]);
		expect(groups.Resonance).toEqual([
			'Call/Dismiss Sprite',
			'Command Sprite',
			'Compile Sprite',
			'Decompile Sprite',
			'Kill Complex Form',
			'Register Sprite'
		]);
		expect(groups.Magic).toEqual([
			'Activate Focus',
			'Alchemy: make a preparation',
			'Assense',
			'Astral Projection',
			'Banish Spirit',
			'Binding',
			'Call Spirit',
			'Command Spirit',
			'Dismiss Spirit',
			'Dispelling',
			'Find reagents',
			'Press through Mana Barrier',
			'Ritual: sealing test',
			'Shift Perception',
			'Summoning'
		]);
		expect(groups.Movement).toEqual(['Drop Prone', 'Evade', 'Kip-Up', 'Run', 'Sprint', 'Stand Up']);
		expect(groups.Other).toEqual([
			'Change Device Mode',
			'Change Linked Device Mode',
			'Drop Object',
			'Gesture',
			'Observe in Detail',
			'Pick Up / Put Down',
			'Speak/Text/Transmit Phrase',
			'Use Simple Device'
		]);
		expect(groups['Gear and people']).toEqual(
			expect.arrayContaining([
				'Hide Gear (Pat-Down)',
				'Playing Possum (Con)',
				'Fence: find a buyer'
			])
		);
		expect(groups.Healing).toEqual([
			'First Aid',
			'Medicine: longer care',
			'Stabilize a dying character'
		]);
		expect(groups.Combat).toEqual(
			expect.arrayContaining(['Take Aim', 'Take Cover', 'Insert Clip', 'Reload Firearm'])
		);
	});

	it('knows which weapon rolls an attack, and the dice the action adds', () => {
		const weapon = (name: string, s = mage) => act(name, s).weapon;
		expect(weapon('Melee Attack')).toEqual({ type: 'Melee', dice: 0 });
		expect(weapon('Shove')).toEqual({ type: 'Melee', dice: 0 });
		for (const name of ['Fire Single-Shot', 'Fire Bow', 'Suppressive Fire', 'Aimed Burst'])
			expect(weapon(name)).toEqual({ type: 'Ranged', dice: 0 });
		// Without its technique an attack cannot be rolled.
		expect(weapon('Flying Kick')).toBeUndefined();
		const trained = sheetOf({
			martialArts: [
				{
					id: 'a',
					name: 'Karate',
					techniques: ['Flying Kick', 'Full Offense'].map((name, i) => ({ id: `t${i}`, name }))
				}
			]
		} as Partial<CharacterInput>);
		expect(weapon('Flying Kick', trained)).toEqual({ type: 'Melee', dice: 1 });
		expect(weapon('Full Offense', trained)).toEqual({ type: 'Melee', dice: 2 });
		expect(weapon('Finishing Move', trained)).toBeUndefined();
	});

	it('writes the test out, with its limit and what it goes against', () => {
		expect(act('Evade')).toMatchObject({
			test: 'Agility + Gymnastics [Physical] (1)',
			threshold: 1,
			limit: { name: 'Physical', value: mage.derived.limitPhysical }
		});
		expect(act('Assense')).toMatchObject({
			test: 'Intuition + Assensing [Astral]',
			limit: { name: 'Astral', value: mage.derived.limitAstral }
		});
		expect(act('Summoning').test).toBe('Magic + Summoning [Force] v. Force');
		expect(act('Banish Spirit').drain).toBe('spirit');
		expect(act('Assense')).not.toHaveProperty('drain');
		expect(act('Blitz')).toMatchObject({ test: '', edgeCost: 1, rolls: [] });
		expect(act('Lucky Duck').edgeCost).toBe(2);
		expect(act('Finishing Move')).toMatchObject({ edgeCost: 1, initiativeCost: 10 });
		expect(act('Dive For Cover').initiativeCost).toBe(5);
		for (const key of ['edgeCost', 'initiativeCost', 'threshold', 'limit', 'missing', 'weapon'])
			expect(act('Take Cover')).not.toHaveProperty(key);
		expect(act('Melee Attack')).not.toHaveProperty('text');
	});

	it('adds up attributes, skills and what the action takes off', () => {
		expect(rolls("Dead Man's Trigger")).toEqual([2 + 6]);
		expect(rolls('Put out a fire')).toEqual([3 + 4]);
		expect(rolls('Assense')).toEqual([['Assensing', 6]]);
		// Defaulting takes 1 off, and a target that is alive 3 more.
		expect(rolls('Use Sensors (Detect or Active Targeting) v. Vehicles')).toEqual([
			['Perception', 3]
		]);
		const alive = 'Use Sensors (Detect or Active Targeting) v. Living Beings';
		expect(rolls(alive)).toEqual([['Perception', 0]]);
		expect(act(alive).rolls[0]!.parts).toContainEqual({ label: 'For this action', value: -3 });
		expect(act('Sprint').rolls[0]!.parts).toContainEqual({
			label: 'Running (defaulting)',
			value: -1
		});
	});

	it('uses the skills the character is trained in before one to default with', () => {
		expect(rolls('Stabilize a dying character')).toEqual([['First Aid', 4]]);
		const medic = sheetOf({ skills: [skill('Medicine', 1)] } as Partial<CharacterInput>);
		expect(rolls('Stabilize a dying character', medic)).toEqual([['Medicine', 6]]);
	});

	it('takes wounds off, and never goes below 0', () => {
		const hurt = sheetOf({ condition: { physical: 9, stun: 0 } } as Partial<CharacterInput>);
		expect(hurt.derived.woundModifier).toBe(-3);
		expect(rolls('Assense', hurt)).toEqual([['Assensing', 3]]);
		expect(rolls('Use Sensors (Detect or Active Targeting) v. Vehicles', hurt)).toEqual([
			['Perception', 0]
		]);
		expect(act('Assense', hurt).rolls[0]!.parts).toContainEqual({ label: 'Wounds', value: -3 });
		expect(act('Assense').rolls[0]!.parts.map((p) => p.label)).toEqual(['Intuition', 'Assensing']);
	});

	it('offers specializations, one more die for an expertise', () => {
		const s = sheetOf({
			skills: [skill('Assensing', 2, 'Aura Reading'), skill('Summoning', 3, 'Spirits of Man', true)]
		} as Partial<CharacterInput>);
		expect(act('Assense', s).rolls[0]!.specializations).toEqual([
			{ name: 'Aura Reading', dice: 2 }
		]);
		expect(act('Summoning', s).rolls[0]!.specializations).toEqual([
			{ name: 'Spirits of Man', dice: 3 }
		]);
	});

	it('knows the sprite a technomancer compiles best', () => {
		const s = sheetOf({
			skills: [skill('Throwing Weapons', 2, 'Aerodynamic'), skill('Compiling', 3, 'Data Sprites')],
			resEnabled: true,
			attributes: { ...attrs({ AGI: 3, CHA: 3 }), RES: { base: 4, karma: 0 } }
		} as Partial<CharacterInput>);
		expect(act('Compile Sprite', s)).toMatchObject({
			drain: 'sprite',
			rolls: [{ specializations: [{ name: 'Data Sprites', dice: 2 }] }]
		});
	});

	it('leaves out what is listed elsewhere: the Matrix, defenses and hidden records', () => {
		const names = mage.actions.map((a) => a.name);
		for (const name of ['Hack on the Fly', 'Block', 'Full Defense', 'Use Skill', 'Agile Defender'])
			expect(names).not.toContain(name);
		expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
	});

	it('counts bonuses to a skill', () => {
		const s = sheetOf({
			qualities: [{ id: 'q', name: 'Perceptive', type: 'Positive' }]
		} as Partial<CharacterInput>);
		expect(rolls('Assense', s)).toEqual([['Assensing', 7]]);
		expect(act('Assense', s).rolls[0]!.parts).toContainEqual({ label: 'Modifiers', value: 1 });
	});

	it('says what is missing', () => {
		expect(act('Compile Sprite')).toMatchObject({ rolls: [], missing: 'Needs Resonance' });
		expect(act('Banish Spirit').missing).toBe('Needs the Banishing skill');
		// The dice of the one patting down are not known, and that is nothing the character lacks.
		expect(act('Hide Gear (Pat-Down)')).toMatchObject({ rolls: [] });
	});

	it('finds the technique that unlocks an action', () => {
		const locked = (name: string, ...techniques: string[]) =>
			lockedOf(name, { rules, techniques: new Set(techniques) });
		expect(locked('Kip-Up')).toBe('Needs the martial arts technique Kip-Up');
		expect(locked('Kip-Up', 'Kip-Up')).toBeUndefined();
		expect(locked('Kip-Up', 'Haymaker')).toBe('Needs the martial arts technique Kip-Up');
		expect(locked('Throw Person (Simple)', 'Throw Person')).toBeUndefined();
		expect(locked('Shadow Block v. Dodge', 'Shadow Block')).toBeUndefined();
		expect(locked('Shadow Block v. Dodge', 'Kip-Up')).toBe(
			'Needs the martial arts technique Shadow Block'
		);
		expect(locked('Counterstrike', 'Yielding Force (Counterstrike)')).toBeUndefined();
		// Any martial art allows an action that has no technique of its name.
		expect(locked('Reversal (Clinch)')).toBe('Needs a martial art');
		expect(locked('Reversal (Clinch)', 'Kip-Up')).toBeUndefined();
	});

	it('leaves out the tests of a book that is not in use', () => {
		const books = (enabledBooks: string[]) => {
			const own = new RulesIndex({ ...dataBundle(), enabledBooks });
			const d = newCharacter({ buildMethod: 'Priority', metatype: { name: 'Human' } });
			const s = buildSheet(d, { rules: own, improvements: [] });
			return s.actions.some((a) => a.name === 'Fence: find a buyer');
		};
		expect([books([]), books(['SR5']), books(['RG'])]).toEqual([true, true, false]);
	});
});
