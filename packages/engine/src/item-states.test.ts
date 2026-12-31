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

	const docOf = (more: object) =>
		newCharacter({
			buildMethod: 'Priority',
			metatype: { sourceId: '', name: 'Human' },
			...more
		} as Parameters<typeof newCharacter>[0]);
	const item = (id: string, more: object = {}) => ({ id, sourceId: '', name: id, ...more });
	const activeOf = (doc: object, start: string) =>
		itemStates(docOf(doc))
			.filter((s) => s.active)
			.flatMap((s) => s.keys)
			.filter((k) => k.startsWith(start));

	it('gives the power of a qi focus while it is worn and bonded', () => {
		const qi = (equipped: boolean, bonded: boolean, name = 'Qi Focus') => ({
			gear: [item('Q', { name, category: 'Foci', equipped, bonded })]
		});
		expect(activeOf(qi(true, true), 'Power')).toEqual(['Power|q-power-0']);
		expect(activeOf(qi(true, false), 'Power')).toEqual([]);
		expect(activeOf(qi(false, true), 'Power')).toEqual([]);
		expect(activeOf(qi(true, true, 'Power Focus'), 'Power')).toEqual([]);
	});

	it('gives the bonuses of a stack while it is worn and bonded, and none of its foci alone', () => {
		const stack = (equipped: boolean, bonded: boolean) => ({
			gear: [item('other'), item('s', { equipped })],
			stackedFoci: [
				{ id: 'st', gearId: 's', bonded, gear: [item('F1', { category: 'Foci' }), item('F2')] }
			]
		});
		expect(activeOf(stack(true, true), 'StackedFocus')).toEqual([
			'StackedFocus|st',
			'StackedFocus|f1',
			'StackedFocus|f2'
		]);
		expect(activeOf(stack(true, true), 'Gear|f')).toEqual([]);
		expect(activeOf(stack(true, false), 'StackedFocus')).toEqual([]);
		expect(activeOf(stack(false, true), 'StackedFocus')).toEqual([]);
	});

	it('needs the wireless of a piece and of what holds it for the bonus of a pair', () => {
		const pair = (parent: boolean, child: boolean) =>
			activeOf(
				{
					cyberware: [
						item('arm', { wirelessOn: parent, children: [item('hand', { wirelessOn: child })] })
					]
				},
				'Cyberware'
			).filter((k) => k.endsWith('pair'));
		expect(pair(true, true)).toEqual(['Cyberware|armwirelesspair', 'Cyberware|handwirelesspair']);
		expect(pair(true, false)).toEqual(['Cyberware|armwirelesspair']);
		expect(pair(false, true)).toEqual([]);
	});

	it('turns off the gear on an underbarrel weapon with either weapon, or with its accessory', () => {
		const gun = (on: boolean, under: boolean, accessory: boolean) => ({
			weapons: [
				item('gun', {
					equipped: on,
					underbarrel: [
						item('under', {
							equipped: under,
							accessories: [item('rail', { equipped: accessory, gear: [item('lens')] })]
						})
					]
				})
			]
		});
		expect(activeOf(gun(true, true, true), 'Gear')).toEqual(['Gear|lens']);
		for (const [a, b, c] of [
			[false, true, true],
			[true, false, true],
			[true, true, false]
		] as const)
			expect(activeOf(gun(a, b, c), 'Gear')).toEqual([]);
	});
});
