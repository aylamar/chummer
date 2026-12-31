// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { newCharacter, weapon, type Character } from './character.ts';
import { applyCareerCommand } from './career.ts';
import { applyCommands, CommandError } from './commands.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe.skipIf(!haveCharacters)('useGear', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `u-${++n}` };
	const carrying = (...items: [name: string, qty: number][]): Character => ({
		...applyCommands(
			newCharacter({ buildMethod: 'Karma', metatype: { name: 'Human', category: 'Metahuman' } }),
			items.map(([name, qty]) => ({ type: 'addItem', kind: 'gear', name, qty })),
			ctx
		),
		created: true
	});
	const use = (doc: Character, count?: number, i = 0) =>
		applyCareerCommand(doc, { type: 'useGear', id: doc.gear[i]!.id, count }, ctx);

	it('uses one or more in play, and takes the item away with the last', () => {
		let doc = carrying(['Slap Patch, Stim Patch', 6], ['Medkit', 1]);
		doc = use(doc);
		expect(doc.gear[0]).toMatchObject({ qty: 5 });
		doc = use(doc, 3);
		expect(doc.gear[0]).toMatchObject({ qty: 2 });
		doc = use(doc, 2);
		expect(doc.gear.map((g) => g.name)).toEqual(['Medkit']);
	});

	it('refuses more than there are, fewer than one and unknown items', () => {
		const doc = carrying(['Reagents, per dram', 10]);
		expect(() => use(doc, 11)).toThrow('Only 10 of Reagents, per dram left.');
		expect(() => use(doc, 0)).toThrow(CommandError);
		expect(() => applyCareerCommand(doc, { type: 'useGear', id: 'nope' }, ctx)).toThrow(
			'Unknown item.'
		);
		doc.gear[0]!.qty = 0.5;
		expect(use(doc).gear).toEqual([]);
	});

	it('takes the grenade to throw away with the last one of its kind', () => {
		const name = 'Grenade: Flash-Bang';
		const doc = carrying([name, 1], [name, 2]);
		doc.weapons = [
			weapon.parse({ id: 'w1', sourceId: '', name, includedInParent: true }),
			weapon.parse({ id: 'w2', sourceId: '', name: 'Knife' })
		];
		const one = use(doc);
		expect(one.weapons.map((w) => w.id)).toEqual(['w1', 'w2']);
		expect(use(one, 2).weapons.map((w) => w.id)).toEqual(['w2']);
	});
});
