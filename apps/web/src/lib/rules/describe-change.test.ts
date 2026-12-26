// SPDX-License-Identifier: GPL-3.0-or-later
import { newCharacter, type AnyCommand, type Character } from '@chummer/engine';
import { describe, expect, it } from 'vitest';
import { describeChange } from './describe-change.ts';

const base = newCharacter({
	buildMethod: 'Karma',
	metatype: { name: 'Human', category: 'Metahuman' },
	identity: { name: 'Razor' },
	buildKarma: 800
});
const gear = { id: 'g1', name: 'Medkit', children: [{ id: 'g2', name: 'Refill' }] };
const doc = { ...base, gear: [gear] } as unknown as Character;
const say = (cmd: AnyCommand, spent = { karma: 0, nuyen: 0 }) =>
	describeChange(
		[cmd],
		{ doc, balances: { karma: 50, nuyen: 5000 } },
		{ doc: base, balances: { karma: 50 - spent.karma, nuyen: 5000 - spent.nuyen } }
	);

describe('describeChange', () => {
	it('names what was raised, bought or sold and for how much', () => {
		expect(say({ type: 'improveSkill', name: 'Influence' }, { karma: 10, nuyen: 0 })).toBe(
			'Raised Influence for 10 karma.'
		);
		expect(say({ type: 'improveAttribute', abbrev: 'AGI' }, { karma: 25, nuyen: 0 })).toBe(
			'Raised Agility for 25 karma.'
		);
		const item = { type: 'addItem', kind: 'gear', name: 'Ammo', qty: 20 } as const;
		expect(say({ type: 'buy', item }, { karma: 0, nuyen: 1200 })).toBe(
			'Bought 20 Ammo for 1,200¥.'
		);
		expect(say({ type: 'buy', item: { ...item, qty: 1 }, free: true })).toBe(
			'Bought Ammo for free.'
		);
		expect(say({ type: 'sell', kind: 'gear', id: 'g1' }, { karma: 0, nuyen: -225.5 })).toBe(
			'Sold Medkit for 225.5¥.'
		);
	});

	it('finds the name of a nested item that is gone', () => {
		expect(say({ type: 'removeItem', kind: 'gear', id: 'g2' })).toBe('Removed Refill.');
		expect(say({ type: 'updateItem', kind: 'gear', id: 'g1', equipped: false })).toBe(
			'Put away Medkit.'
		);
		expect(say({ type: 'removeContact', id: 'none' })).toBe('Removed the contact.');
	});

	it('says whether points went up or down', () => {
		const at = (base: number) =>
			({ doc: { ...doc, skills: [{ name: 'Pistols', base, karma: 0 }] } }) as never;
		const cmd = { type: 'setSkill', name: 'Pistols', base: 1 } as const;
		expect(describeChange([cmd], at(3), at(4))).toBe('Raised Pistols.');
		expect(describeChange([cmd], at(3), at(2))).toBe('Lowered Pistols.');
	});
});
