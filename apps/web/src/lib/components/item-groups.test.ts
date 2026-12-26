// SPDX-License-Identifier: GPL-3.0-or-later
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { groupItems, typeGroup, type GroupKind, type GroupMode } from './item-groups.ts';

const DATA = resolve(import.meta.dirname, '../../../../../.fixtures/data');

const items = [
	{ name: 'Custom Item', category: 'Custom', equipped: true },
	{ name: 'Ammo: APDS', category: 'Ammunition', location: 'Car', legality: 'F' as const },
	{ name: 'Medkit', category: 'Biotech', location: 'Backpack', equipped: false },
	{ name: 'Jazz', category: 'Drugs', legality: 'R' as const },
	{ name: 'Normal Saline', category: 'Drugs' }
];
const grouped = (mode: GroupMode, kind: GroupKind = 'gear') =>
	groupItems(kind, items, mode).map((g) => [g.title, g.items.map((i) => i.name)]);

describe('groupItems', () => {
	it('fills each group by category, in a fixed order, keeping the order inside a group', () => {
		expect(grouped('type')).toEqual([
			['Medical', ['Medkit', 'Normal Saline']],
			['Drugs and toxins', ['Jazz']],
			['Ammo and explosives', ['Ammo: APDS']],
			['Other', ['Custom Item']]
		]);
	});

	it('groups by legality', () => {
		expect(grouped('legality')).toEqual([
			['Legal', ['Custom Item', 'Medkit', 'Normal Saline']],
			['Restricted', ['Jazz']],
			['Forbidden', ['Ammo: APDS']]
		]);
	});

	it('sorts locations by name with unfiled items last', () => {
		expect(grouped('location')).toEqual([
			['Backpack', ['Medkit']],
			['Car', ['Ammo: APDS']],
			['No location', ['Custom Item', 'Jazz', 'Normal Saline']]
		]);
	});

	it('groups by equipped, except for what is never equipped', () => {
		expect(grouped('equipped').map(([title]) => title)).toEqual(['Equipped', 'Not equipped']);
		expect(grouped('equipped')[1]).toEqual(['Not equipped', ['Medkit']]);
		expect(grouped('equipped', 'ware').map(([title]) => title)).toEqual(['Other']);
		expect(grouped('equipped', 'vehicle').map(([title]) => title)).toEqual(['Other']);
		expect(grouped('location', 'ware').map(([title]) => title)).toEqual(['Other']);
	});

	it('puts items with a missing or unknown category in Other', () => {
		expect(typeGroup('gear', { name: 'Thing' })).toBe('other');
		expect(typeGroup('gear', { name: 'Thing', category: 'House Rules' })).toBe('other');
	});

	// Run `pnpm fixtures` for these.
	it.skipIf(!existsSync(DATA)).each([
		['gear', 'gear', 'gear', ['Custom']],
		['weapon', 'weapons', 'weapon', []],
		['armor', 'armor', 'armor', []],
		['vehicle', 'vehicles', 'vehicle', []],
		['ware', 'cyberware', 'cyberware', []],
		['ware', 'bioware', 'bioware', []]
	] as [GroupKind, string, string, string[]][])(
		'knows every %s category in %s.xml',
		(kind, file, tag, unknown) => {
			const xml = readFileSync(resolve(DATA, `${file}.xml`), 'utf8');
			// An item's own category is a direct child; others belong to its requirements.
			const categories = new Set(
				[...xml.matchAll(new RegExp(`^ {4}<${tag}>$([^]*?)^ {4}</${tag}>`, 'gm'))].flatMap(
					(m) => /^ {6}<category[^>]*>([^<]+)</m.exec(m[1])?.[1] ?? []
				)
			);
			expect(categories.size).toBeGreaterThan(4);
			expect(
				[...categories].filter((c) => typeGroup(kind, { name: '', category: c }) === 'other')
			).toEqual(unknown);
		}
	);
});
