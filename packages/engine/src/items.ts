// SPDX-License-Identifier: GPL-3.0-or-later
// The one walk over everything a character owns, so that no caller misses nested items.
import type { ItemKind } from '@chummer/data';
import type { CharacterInput, Cyberware, Gear, Weapon } from './character.ts';

/** The fields that owned items share. Mount options have no id, and not every kind has a rating. */
export interface OwnedItem {
	id?: string;
	sourceId?: string;
	name: string;
	extra?: string;
	source?: string;
	page?: string;
	snapshot?: unknown;
	cost?: string;
	rating?: number;
	/** It came with the item it is part of. */
	includedInParent?: boolean;
}

/** The item something is fitted to or kept in. */
export interface ItemParent {
	kind: ItemKind;
	it: OwnedItem;
}

export const wareKind = (w: Pick<Cyberware, 'kind'>): 'bioware' | 'cyberware' =>
	w.kind === 'Bioware' ? 'bioware' : 'cyberware';

type VehicleInput = NonNullable<CharacterInput['vehicles']>[number];
type VehicleModInput = NonNullable<VehicleInput['mods']>[number];

/**
 * Visit armor, weapons, cyberware, bioware, gear and vehicles with everything in and on them:
 * accessories, mods, weapon mounts and their options, loaded rounds and stacked foci included.
 * An item comes before its parts. Lifestyles and drugs are not items with parts, so not here.
 */
export function visitEquipment(
	doc: CharacterInput,
	visit: (kind: ItemKind, it: OwnedItem, parent?: ItemParent) => void
) {
	const gear = (items: readonly Gear[] | undefined, parent?: ItemParent) => {
		for (const it of items ?? []) {
			visit('gear', it, parent);
			gear(it.children, { kind: 'gear', it });
		}
	};
	const weapons = (items: readonly Weapon[] | undefined, parent?: ItemParent) => {
		for (const it of items ?? []) {
			visit('weapon', it, parent);
			const self: ItemParent = { kind: 'weapon', it };
			for (const a of it.accessories ?? []) {
				visit('accessory', a, self);
				gear(a.gear, { kind: 'accessory', it: a });
			}
			weapons(it.underbarrel, self);
			for (const c of it.clips ?? []) if (c.ammo) gear([c.ammo], self);
		}
	};
	const ware = (items: readonly Cyberware[] | undefined, parent?: ItemParent) => {
		for (const it of items ?? []) {
			const self: ItemParent = { kind: wareKind(it), it };
			visit(self.kind, it, parent);
			ware(it.children, self);
			gear(it.gear, self);
		}
	};
	const vehicleMods = (items: readonly VehicleModInput[] | undefined, parent: ItemParent) => {
		for (const it of items ?? []) {
			visit('vehicleMod', it, parent);
			const self: ItemParent = { kind: 'vehicleMod', it };
			weapons(it.weapons as Weapon[] | undefined, self);
			ware(it.cyberware as Cyberware[] | undefined, self);
		}
	};

	for (const it of doc.armor ?? []) {
		visit('armor', it);
		const self: ItemParent = { kind: 'armor', it };
		for (const m of it.mods ?? []) {
			visit('armorMod', m, self);
			gear(m.gear as Gear[] | undefined, { kind: 'armorMod', it: m });
		}
		gear(it.gear as Gear[] | undefined, self);
	}
	weapons(doc.weapons as Weapon[] | undefined);
	ware(doc.cyberware as Cyberware[] | undefined);
	gear(doc.gear as Gear[] | undefined);
	for (const s of doc.stackedFoci ?? []) gear(s.gear as Gear[] | undefined);
	for (const it of doc.vehicles ?? []) {
		visit('vehicle', it);
		const self: ItemParent = { kind: 'vehicle', it };
		vehicleMods(it.mods, self);
		for (const m of it.weaponMounts ?? []) {
			visit('weaponMount', m, self);
			const mount: ItemParent = { kind: 'weaponMount', it: m };
			for (const o of m.options ?? []) visit('weaponMount', o as OwnedItem, mount);
			weapons(m.weapons as Weapon[] | undefined, mount);
			vehicleMods(m.mods, mount);
		}
		weapons(it.weapons as Weapon[] | undefined, self);
		gear(it.gear as Gear[] | undefined, self);
	}
}
