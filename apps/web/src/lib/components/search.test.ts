// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { countTree, filterTree, matches } from './search.ts';

interface Item {
	name: string;
	children: Item[];
}
const item = (name: string, ...children: Item[]): Item => ({ name, children });
const gear = [
	item('Erika Elite', item('Commlink Functionality', item('Music Player'), item('Earbuds'))),
	item('Spare Clip', item('Ammo: APDS')),
	item('Medkit')
];
const find = (q: string) => filterTree(gear, q, (g) => g.name);

describe('matches', () => {
	it('needs every word, in any order and any text', () => {
		expect(matches('mechanic auto', 'Automotive Mechanic')).toBe(true);
		expect(matches('auto log', 'Automotive Mechanic', 'LOG')).toBe(true);
		expect(matches('auto agi', 'Automotive Mechanic', 'LOG')).toBe(false);
	});

	it('ignores case and accents, and an empty query matches all', () => {
		expect(matches('zoe', 'Zoé: Executive Suite')).toBe(true);
		expect(matches('  ', undefined)).toBe(true);
	});
});

describe('filterTree', () => {
	it('keeps the path to a match and leaves out its siblings', () => {
		expect(find('earbuds')).toEqual([
			item('Erika Elite', item('Commlink Functionality', item('Earbuds')))
		]);
	});

	it('keeps everything inside an item that matches', () => {
		expect(find('spare clip')).toEqual([gear[1]]);
		expect(find('')).toBe(gear);
		expect(find('sword')).toEqual([]);
	});

	it('counts items at every depth', () => {
		expect(countTree(gear)).toBe(7);
	});
});
