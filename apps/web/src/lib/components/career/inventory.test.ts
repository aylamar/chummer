// SPDX-License-Identifier: GPL-3.0-or-later
import { newCharacter } from '@chummer/engine';
import { describe, expect, it } from 'vitest';
import { countTree } from '../search.ts';
import { inventoryGroups } from './inventory.ts';

const doc = newCharacter({
	buildMethod: 'Karma',
	metatype: { name: 'Human' },
	weapons: [
		{ id: 'w1', name: 'Unarmed Attack', category: 'Unarmed' },
		{ id: 'w2', name: 'Ares Predator V', category: 'Heavy Pistols', location: 'Car' }
	],
	gear: [
		{
			id: 'g1',
			name: 'Meta Link',
			children: [{ id: 'g2', name: 'Music Player', children: [{ id: 'g3', name: 'Songs' }] }]
		}
	],
	cyberware: [
		{ id: 'c1', name: 'Datajack', kind: 'Cyberware' },
		{ id: 'c2', name: 'Muscle Toner', kind: 'Bioware', rating: 2 }
	]
});
const group = (id: string) => inventoryGroups(doc).find((g) => g.id === id)!;

describe('inventoryGroups', () => {
	it('leaves out unarmed attacks, which cannot be put away or sold', () => {
		expect(group('weapon').items.map((w) => w.name)).toEqual(['Ares Predator V']);
		expect(group('weapon').items[0].location).toBe('Car');
	});

	it('nests gear inside the item that holds it', () => {
		const [link] = group('gear').items;
		expect(link.children[0].children[0]).toMatchObject({ id: 'g3', kind: 'gear', name: 'Songs' });
		expect(countTree(link.children)).toBe(2);
	});

	it('names bioware as its own kind, so edits and sales reach the right item', () => {
		expect(group('ware').items).toMatchObject([
			{ id: 'c1', kind: 'cyberware' },
			{ id: 'c2', kind: 'bioware', rating: 2 }
		]);
	});
});
