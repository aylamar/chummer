// SPDX-License-Identifier: GPL-3.0-or-later
// Whether something the character owns is legal, restricted or forbidden.
import { textOf, type ItemKind, type RulesIndex, type XmlNodeJson } from '@chummer/data';
import { processFixedValues, type AvailabilitySuffix } from '@chummer/expr';
import type { Character, Cyberware, Gear, Weapon } from './character.ts';

/** '' is legal, 'R' restricted (needs a license), 'F' forbidden. */
export type Legality = AvailabilitySuffix;

interface Item {
	sourceId?: string;
	name: string;
	snapshot?: unknown;
	rating?: number;
}
type Armor = Character['armor'][number];
type Vehicle = Character['vehicles'][number];
type Mod = Vehicle['mods'][number];

const worst = (...found: Legality[]): Legality =>
	found.includes('F') ? 'F' : found.includes('R') ? 'R' : '';

/**
 * Port of the suffix half of TotalAvailTuple in Gear.cs, Weapon.cs, Armor.cs, Cyberware.cs,
 * Vehicle.cs and WeaponMount.cs: an item is as restricted as the worst of itself and what was
 * added to it. Parts that came with it do not count.
 */
export function legalityOf(rules: RulesIndex) {
	const own = (kind: ItemKind, it: Item): Legality => {
		const node = (rules.find(kind, it.sourceId ?? '', it.name)?.node ?? it.snapshot) as
			XmlNodeJson | undefined;
		// Bio-weapons and the like: "8R or Gear".
		const avail = processFixedValues(textOf(node, 'avail') ?? '', it.rating ?? 0)
			.trim()
			.replace(/ or Gear$/, '');
		return avail.endsWith('F') ? 'F' : avail.endsWith('R') ? 'R' : '';
	};
	const added = <T extends { includedInParent?: boolean }>(
		items: readonly T[],
		of: (it: T) => Legality
	) => worst(...items.filter((it) => !it.includedInParent).map(of));

	const gear = (g: Gear): Legality => worst(own('gear', g), added(g.children, gear));
	// CHUMMER: unequipped accessories and vehicle parts do not count, but armor mods always do. Gear
	// inside an accessory or armor mod counts through it.
	const weapon = (w: Weapon): Legality =>
		worst(
			own('weapon', w),
			added(w.underbarrel, weapon),
			added(
				w.accessories.filter((a) => a.equipped),
				(a) => worst(own('accessory', a), added(a.gear, gear))
			)
		);
	const armor = (a: Armor): Legality =>
		worst(
			own('armor', a),
			added(a.mods, (m) => worst(own('armorMod', m), added(m.gear, gear))),
			added(a.gear, gear)
		);
	const ware = (c: Cyberware): Legality =>
		worst(
			own(c.kind === 'Bioware' ? 'bioware' : 'cyberware', c),
			added(c.children, ware),
			added(c.gear, gear)
		);
	const vehicleMod = (m: Mod): Legality =>
		worst(own('vehicleMod', m), added(m.weapons, weapon), added(m.cyberware, ware));
	const vehicle = (v: Vehicle): Legality =>
		worst(
			own('vehicle', v),
			added(
				v.mods.filter((m) => m.equipped),
				vehicleMod
			),
			// CHUMMER: a mount counts its options and mods, but not the weapon on it.
			added(v.weaponMounts, (m) =>
				worst(
					own('weaponMount', m),
					...m.options.map((o) => own('weaponMount', o)),
					added(
						m.mods.filter((x) => x.equipped),
						vehicleMod
					)
				)
			),
			added(
				v.weapons.filter((w) => w.equipped),
				weapon
			),
			added(v.gear, gear)
		);
	return { gear, weapon, armor, ware, vehicle };
}
