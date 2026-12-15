// SPDX-License-Identifier: GPL-3.0-or-later
import { RulesIndex } from '@chummer/data';
import { describe, expect, it } from 'vitest';
import { checkBuild } from './build.ts';
import { newCharacter, type Character } from './character.ts';
import { armorCapacityRemaining, capacityValue, overCapacity, vehicleSlots } from './capacity.ts';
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
});
