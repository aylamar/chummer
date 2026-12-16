// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { newCharacter, type Character } from './character.ts';
import { applyCommand, applyCommands, CommandError, type Command } from './commands.ts';
import { collectImprovements } from './collect.ts';
import { nuyenOfItems } from './build.ts';
import { buildSheet } from './sheet.ts';
import { parseVehicleBonus } from './vehicles.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe('parseVehicleBonus (Vehicle.ParseBonus)', () => {
	it('adds signed bonuses and replaces with unsigned ones', () => {
		expect(parseVehicleBonus('+Rating', 3, 5, 'Handling')).toBe(3);
		expect(parseVehicleBonus('+Rating', 3, 5, 'Handling', false)).toBe(0);
		expect(parseVehicleBonus('Rating', 4, 2, 'Sensor', false)).toBe(4);
		expect(parseVehicleBonus('Rating', 4, 2, 'Sensor')).toBe(0);
		expect(parseVehicleBonus('+Seats * 0.5', 0, 4, 'Seats')).toBe(2);
		// A plain number counts in both passes, as Chummer's parse shortcut does.
		expect(parseVehicleBonus('-1', 0, 5, 'Handling')).toBe(-1);
		expect(parseVehicleBonus('-1', 0, 5, 'Handling', false)).toBe(-1);
		expect(parseVehicleBonus(undefined, 0, 5, 'Body')).toBe(0);
		expect(parseVehicleBonus('+Bogus(', 1, 5, 'Body')).toBe(0);
	});
});

describe.skipIf(!haveCharacters)('vehicle stats (Vehicle.TotalHandling and friends)', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `v-${++n}` };
	const start = (cmds: Command[]): Character =>
		applyCommands(
			newCharacter({ buildMethod: 'Karma', metatype: { name: 'Human', category: 'Metahuman' } }),
			cmds,
			ctx
		);
	const sheet = (doc: Character) =>
		buildSheet(doc, { rules, improvements: collectImprovements(doc, rules).improvements });

	it('comes with its built-in mods and gear at no extra cost', () => {
		const doc = start([
			{ type: 'addItem', kind: 'vehicle', name: 'Steel Lynx Combat Drone (Large)' }
		]);
		const v = doc.vehicles[0]!;
		expect(v.mods).toMatchObject([{ name: 'Rigger Interface', includedInParent: true }]);
		expect(v.gear).toMatchObject([{ name: 'Sensor Array', rating: 3, includedInParent: true }]);
		const worth = nuyenOfItems(doc, rules, { improvements: [] });
		expect(worth).toBe(25000);
		expect(sheet(doc).vehicles[0]).toMatchObject({
			handling: '5',
			speed: '4',
			accel: '2',
			body: '6',
			armor: '12',
			pilot: '3',
			sensor: '3',
			drone: true,
			// Large drones: 6 + half of Body 6.
			physicalCM: 9,
			// Device rating falls back to Pilot 3: 8 + 2.
			deviceRating: 3,
			matrixCM: 10
		});
	});

	it('applies handling, armor and pilot mods; off-road values stay apart', () => {
		let doc = start([{ type: 'addItem', kind: 'vehicle', name: 'Harley-Davidson Nightmare' }]);
		const id = doc.vehicles[0]!.id;
		expect(sheet(doc).vehicles[0]).toMatchObject({ handling: '4/3', physicalCM: 16 });
		doc = applyCommands(
			doc,
			[
				{
					type: 'addItem',
					kind: 'vehicleMod',
					name: 'Handling Enhancement',
					parentId: id,
					rating: 2
				},
				{ type: 'addItem', kind: 'vehicleMod', name: 'Armor (Standard)', parentId: id, rating: 6 },
				{ type: 'addItem', kind: 'vehicleMod', name: 'Pilot Enhancement', parentId: id, rating: 4 },
				{ type: 'addItem', kind: 'vehicleMod', name: 'Off-Road Tires', parentId: id, rating: 4 }
			],
			ctx
		);
		const v = sheet(doc).vehicles[0]!;
		// 4 + 2 - 1 on road, 3 + 2 + 1 off road; armor is capped at Body + Armor = 16.
		expect(v).toMatchObject({ handling: '5/6', armor: '14', pilot: '4' });
		expect(() =>
			applyCommand(
				doc,
				{ type: 'addItem', kind: 'vehicleMod', name: 'Armor (Concealed)', parentId: id, rating: 9 },
				ctx
			)
		).toThrow(CommandError);
	});

	it('tracks vehicle damage and lists autosofts with Pilot + rating', () => {
		let doc = start([
			{ type: 'addItem', kind: 'vehicle', name: 'Steel Lynx Combat Drone (Large)' }
		]);
		const v = doc.vehicles[0]!;
		doc.vehicles[0]!.gear.push({
			...doc.vehicles[0]!.gear[0]!,
			id: 'soft',
			sourceId: rules.find('gear', '', 'Clearsight Autosoft')!.id,
			name: 'Clearsight Autosoft',
			category: 'Autosofts',
			rating: 2,
			includedInParent: false
		});
		doc = applyCommand(doc, { type: 'setVehicleDamage', id: v.id, physical: 4, matrix: 2 }, ctx);
		const s = sheet(doc).vehicles[0]!;
		expect(s).toMatchObject({ physicalCMFilled: 4, matrixCMFilled: 2 });
		expect(s.autosofts).toEqual([{ name: 'Clearsight Autosoft', rating: 2, pool: 5 }]);
		expect(() =>
			applyCommand(doc, { type: 'setVehicleDamage', id: 'nope', physical: 1 }, ctx)
		).toThrow(CommandError);
	});
});
