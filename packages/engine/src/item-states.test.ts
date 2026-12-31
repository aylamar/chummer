// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { newCharacter } from './character.ts';
import { itemStates } from './item-states.ts';

describe('itemStates', () => {
	it('needs a focus to be bonded and equipped, with what it sits in', () => {
		const focus = (id: string, on = true) => ({
			id,
			sourceId: '',
			name: 'Power Focus',
			category: 'Foci',
			bonded: true,
			equipped: on
		});
		const doc = newCharacter({
			buildMethod: 'Priority',
			metatype: { sourceId: '', name: 'Human' },
			gear: [
				focus('F1'),
				{ ...focus('f2'), bonded: false },
				{ id: 'bag', sourceId: '', name: 'Bag', equipped: false, children: [focus('f3')] }
			],
			armor: [{ id: 'a', sourceId: '', name: 'Coat', equipped: false, gear: [focus('f4')] }],
			cyberware: [
				{
					id: 'c',
					sourceId: '',
					name: 'Arm',
					children: [{ id: 'c2', sourceId: '', name: 'Part', gear: [focus('f5')] }]
				}
			]
		} as Parameters<typeof newCharacter>[0]);
		expect(
			itemStates(doc)
				.filter((f) => f.kind === 'focus')
				.map((f) => [f.keys[0], f.active])
		).toEqual([
			['Gear|f1', true],
			['Gear|f2', false],
			['Gear|f3', false],
			['Gear|f4', false],
			['Gear|f5', true]
		]);
	});

	it('turns off what sits in unequipped armor and weapons', () => {
		const item = (id: string) => ({ id, sourceId: '', name: id });
		const state = (armorOn: boolean, modOn: boolean, weaponOn: boolean, wirelessOn: boolean) => {
			const doc = newCharacter({
				buildMethod: 'Priority',
				metatype: { sourceId: '', name: 'Human' },
				armor: [
					{
						...item('coat'),
						equipped: armorOn,
						wirelessOn,
						mods: [{ ...item('mod'), equipped: modOn, gear: [item('mask')] }],
						gear: [item('radio')]
					}
				],
				weapons: [
					{
						...item('gun'),
						equipped: weaponOn,
						accessories: [{ ...item('scope'), gear: [item('lens')] }]
					}
				]
			} as Parameters<typeof newCharacter>[0]);
			return itemStates(doc)
				.filter((s) => s.active)
				.map((s) => s.keys[0]);
		};
		const gun = ['WeaponAccessory|scope', 'Gear|lens'];
		expect(state(true, true, true, true)).toEqual([
			'Armor|coat',
			'Armor|coatwireless',
			'ArmorMod|mod',
			'Gear|mask',
			'Gear|radio',
			...gun
		]);
		expect(state(true, false, true, false)).toEqual(['Armor|coat', 'Gear|radio', ...gun]);
		expect(state(false, true, false, true)).toEqual(['WeaponAccessory|scope']);
	});

	it('needs the wireless of what holds an item for its wireless bonus', () => {
		const item = (id: string, wirelessOn: boolean) => ({ id, sourceId: '', name: id, wirelessOn });
		const on = (parent: boolean, child: boolean) =>
			itemStates(
				newCharacter({
					buildMethod: 'Priority',
					metatype: { sourceId: '', name: 'Human' },
					gear: [{ ...item('glasses', parent), children: [item('vision', child)] }],
					cyberware: [
						{
							...item('eyes', parent),
							children: [item('laser', child)],
							gear: [item('chip', child)]
						}
					]
				} as Parameters<typeof newCharacter>[0])
			)
				.filter((s) => s.kind === 'wireless' && s.active)
				.map((s) => s.keys[0]);
		const parents = ['Gear|glasseswireless', 'Cyberware|eyeswireless'];
		expect(on(true, true)).toEqual([
			parents[0],
			'Gear|visionwireless',
			parents[1],
			'Gear|chipwireless',
			'Cyberware|laserwireless'
		]);
		expect(on(true, false)).toEqual(parents);
		expect(on(false, true)).toEqual([]);
	});
});
