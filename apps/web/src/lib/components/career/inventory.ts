// SPDX-License-Identifier: GPL-3.0-or-later
// The character's belongings as the career Gear tab lists them.
import type { Character, ListKind, LocationList } from '@chummer/engine';

export type SectionId = 'weapon' | 'armor' | 'gear' | 'ware' | 'vehicle';

export interface Item {
	id: string;
	kind: Extract<ListKind, 'weapon' | 'armor' | 'gear' | 'cyberware' | 'bioware' | 'vehicle'>;
	name: string;
	category?: string;
	legality?: 'R' | 'F';
	extra?: string;
	rating?: number;
	qty?: number;
	equipped?: boolean;
	wirelessOn?: boolean;
	location?: string;
	notes?: string;
	children: Item[];
}

export interface Group {
	id: SectionId;
	title: string;
	/** Where its items can be stored. */
	list?: LocationList;
	/** Whether the items can be equipped (cyberware is always in). */
	equip: boolean;
	/** What the section's shop buttons sell. */
	buy: { kind: ListKind; label: string }[];
	/** What can be bought for one of its items. */
	fits?: { kind: ListKind; label: string };
	items: Item[];
}

const gearItem = (g: Character['gear'][number]): Item => ({
	...g,
	kind: 'gear',
	children: g.children.map(gearItem)
});

export function inventoryGroups(doc: Character): Group[] {
	return [
		{
			id: 'weapon',
			title: 'Weapons',
			list: 'weapons',
			equip: true,
			buy: [{ kind: 'weapon', label: 'weapon' }],
			fits: { kind: 'accessory', label: 'accessory' },
			// Unarmed attacks come with the body: they cannot be put away or sold.
			items: doc.weapons
				.filter((w) => w.category !== 'Unarmed')
				.map((w) => ({ ...w, kind: 'weapon', children: [] }))
		},
		{
			id: 'armor',
			title: 'Armor',
			list: 'armor',
			equip: true,
			buy: [{ kind: 'armor', label: 'armor' }],
			fits: { kind: 'armorMod', label: 'mod' },
			items: doc.armor.map((a) => ({ ...a, kind: 'armor', children: [] }))
		},
		{
			id: 'gear',
			title: 'Gear',
			list: 'gear',
			equip: true,
			buy: [{ kind: 'gear', label: 'gear' }],
			items: doc.gear.map(gearItem)
		},
		{
			id: 'ware',
			title: 'Cyberware and bioware',
			equip: false,
			buy: [
				{ kind: 'cyberware', label: 'cyberware' },
				{ kind: 'bioware', label: 'bioware' }
			],
			items: doc.cyberware.map((c) => ({
				id: c.id,
				kind: c.kind === 'Bioware' ? 'bioware' : 'cyberware',
				name: c.name,
				category: c.category,
				extra: c.extra,
				rating: c.rating,
				wirelessOn: c.wirelessOn,
				notes: c.notes,
				children: []
			}))
		},
		{
			id: 'vehicle',
			title: 'Vehicles and drones',
			list: 'vehicles',
			equip: false,
			buy: [{ kind: 'vehicle', label: 'vehicle' }],
			fits: { kind: 'vehicleMod', label: 'mod' },
			items: doc.vehicles.map((v) => ({ ...v, kind: 'vehicle', children: [] }))
		}
	];
}
