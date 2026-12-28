// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { newCharacter, parseCharacter, type CharacterInput } from './character.ts';
import { visitEquipment } from './items.ts';

const gear = (name: string, more = {}) => ({ id: name, name, ...more });
const weapon = (name: string, more = {}) => ({ id: name, name, ...more });

/** One of everything that can hold something else. */
const everything: Partial<CharacterInput> = {
	armor: [
		{
			id: 'armor',
			name: 'armor',
			mods: [{ id: 'armor mod', name: 'armor mod', gear: [gear('in armor mod')] }],
			gear: [gear('in armor', { children: [gear('in armor gear')] })]
		}
	],
	weapons: [
		weapon('gun', {
			accessories: [{ id: 'scope', name: 'scope', gear: [gear('in scope')] }],
			underbarrel: [weapon('launcher', { clips: [{ ammo: gear('grenades'), rounds: 6 }] })],
			clips: [{ ammo: gear('rounds'), rounds: 10 }, { rounds: 0 }]
		})
	],
	cyberware: [
		{
			id: 'arm',
			name: 'arm',
			children: [{ id: 'muscle', name: 'muscle', kind: 'Bioware' }],
			gear: [gear('in arm')]
		}
	],
	gear: [gear('carried')],
	stackedFoci: [{ id: 'stack', gearId: 'focus', gear: [gear('focus')] }],
	vehicles: [
		{
			id: 'van',
			name: 'van',
			mods: [
				{
					id: 'mechanical arm',
					name: 'mechanical arm',
					weapons: [weapon('held')],
					cyberware: [{ id: 'drone leg', name: 'drone leg' }]
				}
			],
			weaponMounts: [
				{
					id: 'turret',
					name: 'turret',
					options: [{ sourceId: 'o', name: 'remote' }],
					weapons: [weapon('cannon')],
					mods: [{ id: 'ammo bin', name: 'ammo bin' }]
				}
			],
			weapons: [weapon('ram')],
			gear: [gear('in van')]
		}
	]
};

describe('visitEquipment', () => {
	it('reaches every nested item once, each after the item it is in', () => {
		const doc = parseCharacter({
			...newCharacter({ buildMethod: 'Karma', metatype: { name: 'Human' } }),
			...everything
		});
		const seen: string[] = [];
		visitEquipment(doc, (kind, it, parent) => {
			if (parent) expect(seen.join()).toContain(parent.it.name);
			seen.push(`${kind}: ${parent ? `${parent.it.name} > ` : ''}${it.name}`);
		});
		expect(seen).toEqual([
			'armor: armor',
			'armorMod: armor > armor mod',
			'gear: armor mod > in armor mod',
			'gear: armor > in armor',
			'gear: in armor > in armor gear',
			'weapon: gun',
			'accessory: gun > scope',
			'gear: scope > in scope',
			'weapon: gun > launcher',
			'gear: launcher > grenades',
			'gear: gun > rounds',
			'cyberware: arm',
			'bioware: arm > muscle',
			'gear: arm > in arm',
			'gear: carried',
			'gear: focus',
			'vehicle: van',
			'vehicleMod: van > mechanical arm',
			'weapon: mechanical arm > held',
			'cyberware: mechanical arm > drone leg',
			'weaponMount: van > turret',
			'weaponMount: turret > remote',
			'weapon: turret > cannon',
			'vehicleMod: turret > ammo bin',
			'weapon: van > ram',
			'gear: van > in van'
		]);
	});

	it('takes a document with only its required fields', () => {
		const seen: string[] = [];
		const bare = { metatype: { name: 'Human' }, buildMethod: 'Karma' } as CharacterInput;
		visitEquipment(bare, (kind) => seen.push(kind));
		visitEquipment({ ...bare, vehicles: [{ id: 'v', name: 'van' }] }, (kind) => seen.push(kind));
		expect(seen).toEqual(['vehicle']);
	});
});
