// SPDX-License-Identifier: GPL-3.0-or-later
import { RulesIndex } from '@chummer/data';
import { describe, expect, it } from 'vitest';
import { checkBuild } from './build.ts';
import { newCharacter, type Character, type Cyberware, type Gear } from './character.ts';
import {
	armorCapacityRemaining,
	capacityValue,
	cyberwareCapacityRemaining,
	gearCapacityRemaining,
	ownCapacity,
	overCapacity,
	pluginCapacity,
	vehicleSlots
} from './capacity.ts';
import { collectImprovements } from './collect.ts';
import { applyCommands, type Command } from './commands.ts';
import { buildSheet } from './sheet.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe('capacity values', () => {
	it('reads brackets, ratings, fixed values and the second half of "x/[y]"', () => {
		expect(capacityValue('[2]', 1)).toBe(2);
		expect(capacityValue('12', 1)).toBe(12);
		expect(capacityValue('[Rating]', 3)).toBe(3);
		expect(capacityValue('FixedValues([1],[2],[3])', 2)).toBe(2);
		expect(capacityValue('3/[1]', 1)).toBe(1);
		expect(capacityValue(undefined, 1)).toBe(0);
		expect(capacityValue('[-(Capacity * 0.5 + 0.5*(Capacity mod 2))]', 0, 3)).toBe(-2);
	});
	it('splits what an item holds from what it costs inside another', () => {
		expect(ownCapacity('(Rating * 4)', 2)).toBe(8);
		expect(ownCapacity('6/[2]', 1)).toBe(6);
		expect(ownCapacity('[1]', 1)).toBeUndefined();
		expect(pluginCapacity('6/[2]', 1)).toBe(2);
		expect(pluginCapacity('[Rating]', 3)).toBe(3);
		expect(pluginCapacity('[*]', 3)).toBe(0);
		expect(pluginCapacity('4', 3)).toBe(0);
	});
});

describe('capacity with stub records', () => {
	// Records by name: just the fields the checks read.
	const records: Record<string, Record<string, string>> = {
		Case: { capacity: '3' },
		Chip: { capacity: '[1]' },
		Arm: { capacity: '10', hasmodularmount: 'limb' },
		Hand: { capacity: '[4]', plugsintomodularmount: 'limb' },
		Spur: { capacity: '[3]' },
		Bone: { capacity: '2' },
		Vest: { armorcapacity: '4' },
		Pocket: { armorcapacity: '[2]' }
	};
	const rules = {
		find: (_kind: string, _id: string, name: string) =>
			records[name]
				? { node: { n: 'x', c: Object.entries(records[name]).map(([n, t]) => ({ n, t })) } }
				: undefined
	} as unknown as RulesIndex;
	const gear = (name: string, more: Partial<Gear> = {}): Gear =>
		({
			id: name,
			sourceId: '',
			name,
			rating: 1,
			qty: 1,
			includedInParent: false,
			children: [],
			...more
		}) as Gear;
	const ware = (name: string, more: Partial<Cyberware> = {}): Cyberware =>
		({
			id: name,
			sourceId: '',
			name,
			kind: 'Cyberware',
			rating: 1,
			includedInParent: false,
			children: [],
			gear: [],
			...more
		}) as Cyberware;

	it('fills gear with plugins, by quantity, skipping included ones', () => {
		expect(
			gearCapacityRemaining(gear('Case', { children: [gear('Chip', { qty: 2 })] }), rules)
		).toBe(1);
		expect(
			gearCapacityRemaining(
				gear('Case', { children: [gear('Chip', { qty: 9, includedInParent: true })] }),
				rules
			)
		).toBe(3);
		expect(gearCapacityRemaining(gear('Chip'), rules)).toBeUndefined();
	});

	it('skips parts that plug into a modular mount and counts gear in ware', () => {
		const arm = ware('Arm', { children: [ware('Hand'), ware('Spur')], gear: [gear('Chip')] });
		expect(cyberwareCapacityRemaining(arm, rules)).toBe(6);
		expect(
			cyberwareCapacityRemaining(
				ware('Bone', { kind: 'Bioware', children: [ware('Spur', { includedInParent: true })] }),
				rules
			)
		).toBe(2);
	});

	it('flags gear in armor, ware and accessories', () => {
		const doc = {
			armor: [
				{ name: 'Vest', sourceId: '', rating: 0, mods: [], gear: [gear('Pocket', { qty: 3 })] }
			],
			vehicles: [],
			gear: [gear('Case', { children: [gear('Chip', { qty: 4 })] })],
			weapons: [{ accessories: [{ gear: [] }] }],
			cyberware: [ware('Bone', { gear: [gear('Case', { children: [gear('Chip', { qty: 5 })] })] })]
		} as unknown as Character;
		expect(overCapacity(doc, rules)).toEqual(['Vest', 'Case', 'Case']);
	});
});

describe.skipIf(!haveCharacters)('capacity checks', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `c-${++n}` };
	const human = { name: 'Human', category: 'Metahuman' };
	const start = (more: Command[]) =>
		applyCommands(newCharacter({ buildMethod: 'Karma', metatype: human }), more, ctx);
	const problems = (doc: Character) => {
		const improvements = collectImprovements(doc, rules).improvements;
		return checkBuild(doc, { rules, improvements, sheet: buildSheet(doc, { rules, improvements }) })
			.problems;
	};

	it('subtracts armor mods from the armor capacity', () => {
		let doc = start([{ type: 'addItem', kind: 'armor', name: 'Armor Jacket' }]);
		const id = doc.armor[0]!.id;
		expect(armorCapacityRemaining(doc.armor[0]!, rules)).toBe(12);
		doc = applyCommands(
			doc,
			[
				{ type: 'addItem', kind: 'armorMod', name: 'Fire Resistance', rating: 6, parentId: id },
				{ type: 'addItem', kind: 'armorMod', name: 'Fire Resistance', rating: 5, parentId: id }
			],
			ctx
		);
		expect(armorCapacityRemaining(doc.armor[0]!, rules)).toBe(1);
		doc = applyCommands(
			doc,
			[{ type: 'addItem', kind: 'armorMod', name: 'Fire Resistance', rating: 2, parentId: id }],
			ctx
		);
		expect(overCapacity(doc, rules)).toEqual(['Armor Jacket']);
		expect(problems(doc)).toContain('Over capacity: Armor Jacket.');
	});

	it('counts vehicle mod slots against max(Body, 4)', () => {
		let doc = start([{ type: 'addItem', kind: 'vehicle', name: 'Dodge Scoot (Scooter)' }]);
		const id = doc.vehicles[0]!.id;
		expect(vehicleSlots(doc.vehicles[0]!, rules)).toEqual({ slots: 4, used: 0 });
		doc = applyCommands(
			doc,
			[
				{ type: 'addItem', kind: 'vehicleMod', name: 'Multifuel Engine', parentId: id },
				{
					type: 'addItem',
					kind: 'vehicleMod',
					name: 'Secondary Propulsion (Tracked)',
					parentId: id
				}
			],
			ctx
		);
		expect(vehicleSlots(doc.vehicles[0]!, rules)).toEqual({ slots: 4, used: 10 });
		expect(overCapacity(doc, rules)).toEqual(['Dodge Scoot (Scooter)']);
	});

	it('counts parts against the capacity of cyberware', () => {
		const add = (doc: Character, cmd: Command) => applyCommands(doc, [cmd], ctx);
		let doc = start([
			{ type: 'addItem', kind: 'cyberware', name: 'Cybereyes Basic System', rating: 1 }
		]);
		const id = doc.cyberware[0]!.id;
		for (let i = 0; i < 4; i++)
			doc = add(doc, {
				type: 'addItem',
				kind: 'cyberware',
				name: 'Flare Compensation',
				parentId: id
			});
		expect(cyberwareCapacityRemaining(doc.cyberware[0]!, rules)).toBe(0);
		expect(overCapacity(doc, rules)).toEqual([]);
		doc = add(doc, {
			type: 'addItem',
			kind: 'cyberware',
			name: 'Flare Compensation',
			parentId: id
		});
		expect(overCapacity(doc, rules)).toEqual(['Cybereyes Basic System']);
	});

	it('gives gear with no capacity nothing to check', () => {
		const doc = start([{ type: 'addItem', kind: 'gear', name: 'Meta Link' }]);
		expect(overCapacity(doc, rules)).toEqual([]);
	});
});
