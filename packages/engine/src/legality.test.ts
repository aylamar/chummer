// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex, textOf } from '@chummer/data';
import { newCharacter, type Character } from './character.ts';
import { legalityOf } from './legality.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe.skipIf(!haveCharacters)('legalityOf (the suffix of TotalAvailTuple)', () => {
	const rules = new RulesIndex(dataBundle());
	const legality = legalityOf(rules);
	const doc = (over: Record<string, unknown>): Character =>
		newCharacter({ buildMethod: 'Karma', metatype: { name: 'Human' }, ...over });
	const suffix = (kind: Parameters<RulesIndex['find']>[0], name: string) =>
		textOf(rules.find(kind, '', name)?.node, 'avail')?.slice(-1);

	it('reads the letter of plain, rated and per-rating availability', () => {
		const of = (name: string, rating = 0) =>
			legality.gear(doc({ gear: [{ id: 'g', name, rating }] }).gear[0]!);
		expect(of('Medkit', 6)).toBe('');
		expect(of('Ammo: APDS')).toBe('F');
		expect(of('Fake SIN', 4)).toBe('F');
		expect(of('Fake License', 4)).toBe('F');
		expect(of('No such thing')).toBe('');
	});

	it('takes the worst of an item and what was added to it, not what came with it', () => {
		const gear = (includedInParent: boolean) =>
			legality.gear(
				doc({
					gear: [
						{
							id: 'a',
							name: 'Medkit',
							children: [{ id: 'b', name: 'Ammo: APDS', includedInParent }]
						}
					]
				}).gear[0]!
			);
		expect(gear(false)).toBe('F');
		expect(gear(true)).toBe('');
	});

	it('counts equipped weapon accessories only', () => {
		expect(suffix('weapon', 'Ares Predator V')).toBe('R');
		expect(suffix('accessory', 'Silencer/Suppressor')).toBe('F');
		const of = (equipped: boolean) =>
			legality.weapon(
				doc({
					weapons: [
						{
							id: 'w',
							name: 'Ares Predator V',
							accessories: [{ id: 'x', name: 'Silencer/Suppressor', equipped }]
						}
					]
				}).weapons[0]!
			);
		expect(of(true)).toBe('F');
		expect(of(false)).toBe('R');
	});

	it('looks into armor, ware and vehicles', () => {
		const apds = { id: 'g', name: 'Ammo: APDS' };
		const d = doc({
			armor: [
				{ id: 'a1', name: 'Armor Jacket' },
				{ id: 'a2', name: 'Armor Jacket', mods: [{ id: 'm', name: 'Custom', gear: [apds] }] }
			],
			cyberware: [
				{ id: 'c1', name: 'Wired Reflexes', rating: 1 },
				{ id: 'c2', name: 'Datajack', gear: [apds] },
				{ id: 'c3', name: 'Datajack' }
			],
			vehicles: [
				{ id: 'v1', name: 'Dodge Scoot (Scooter)' },
				{
					id: 'v2',
					name: 'Dodge Scoot (Scooter)',
					mods: [{ id: 'm', name: 'Custom', weapons: [{ id: 'w', name: 'Ares Predator V' }] }]
				},
				{
					id: 'v3',
					name: 'Dodge Scoot (Scooter)',
					// CHUMMER: the weapon on a mount does not count, only the mount.
					weaponMounts: [
						{ id: 'wm', name: 'None', weapons: [{ id: 'w', name: 'Ares Predator V' }] }
					]
				}
			]
		});
		expect(d.armor.map(legality.armor)).toEqual(['', 'F']);
		expect(d.cyberware.map(legality.ware)).toEqual(['R', 'F', '']);
		expect(d.vehicles.map(legality.vehicle)).toEqual(['', 'R', '']);
	});

	it('reads "8R or Gear" bioware', () => {
		const rec = rules.bundle.files['bioware.xml']!.biowares!.find((r) =>
			textOf(r.node, 'avail')?.endsWith('R or Gear')
		)!;
		const d = doc({ cyberware: [{ id: 'b', name: rec.name, kind: 'Bioware', rating: 1 }] });
		expect(legality.ware(d.cyberware[0]!)).toBe('R');
	});
});
