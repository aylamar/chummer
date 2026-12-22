// SPDX-License-Identifier: GPL-3.0-or-later
// The weapons, accessories and weapon mounts that come with an item when it is bought.
import {
	childNode,
	childNodes,
	numberOf,
	textOf,
	type DataRecord,
	type RulesIndex,
	type XmlNodeJson
} from '@chummer/data';
import type { Character, Gear, Weapon } from './character.ts';

type Accessory = Weapon['accessories'][number];
type Vehicle = Character['vehicles'][number];
type WeaponMount = Vehicle['weaponMounts'][number];
type VehicleMod = Vehicle['mods'][number];

export interface IncludedContext {
	rules: RulesIndex;
	newId: () => string;
}

const recordFields = (rec: DataRecord, newId: () => string) => ({
	id: newId(),
	sourceId: rec.id.toLowerCase(),
	name: rec.name,
	category: rec.category || undefined,
	source: rec.source || undefined,
	page: rec.page || undefined
});

/**
 * Gear an included accessory comes with: each <gears><usegear>, at no cost. Port of Weapon.cs:
 * CreateCore (the usegear loop): the gear by name, and by category when given.
 * CHUMMER: the gear's own included children are not added, as for gear bought on its own here.
 */
function useGear(entry: XmlNodeJson, ctx: IncludedContext): Gear[] {
	const out: Gear[] = [];
	for (const u of childNodes(childNode(entry, 'gears'), 'usegear')) {
		const nameNode = childNode(u, 'name');
		const name = nameNode?.t?.trim();
		const category = textOf(u, 'category');
		const rec = (ctx.rules.bundle.files['gear.xml']?.gears ?? []).find(
			(g) => (!name || g.name === name) && (!category || g.category === category)
		);
		if (!rec) continue;
		const qty = Number(nameNode?.a?.qty ?? 1);
		out.push({
			...recordFields(rec, ctx.newId),
			...(textOf(u, 'source') ? { source: textOf(u, 'source') } : {}),
			...(textOf(u, 'page') ? { page: textOf(u, 'page') } : {}),
			extra: nameNode?.a?.select || undefined,
			rating: Math.trunc(numberOf(u, 'rating')) || 0,
			qty: Number.isFinite(qty) ? qty : 1,
			equipped: true,
			wirelessOn: false,
			includedInParent: true,
			bonded: false,
			children: []
		});
	}
	return out;
}

function accessory(
	rec: DataRecord,
	mount: string,
	extraMount: string,
	rating: number,
	gear: Gear[],
	ctx: IncludedContext
): Accessory {
	return {
		...recordFields(rec, ctx.newId),
		mount: mount === 'None' ? undefined : mount,
		extraMount: extraMount === 'None' ? undefined : extraMount,
		rating,
		equipped: true,
		includedInParent: true,
		wirelessOn: false,
		gear
	};
}

/**
 * The accessories a weapon record comes with. Port of Weapon.cs: CreateCore: each
 * <accessories><accessory>, on the Internal mount unless the entry has a <mount>.
 * CHUMMER: with a <mount> in the entry, Chummer takes the mount (and extra mount) from the
 * accessory's own record, not from the entry.
 */
function weaponAccessories(node: XmlNodeJson | undefined, ctx: IncludedContext): Accessory[] {
	const out: Accessory[] = [];
	for (const entry of childNodes(childNode(node, 'accessories'), 'accessory')) {
		const name = textOf(entry, 'name');
		const rec = name ? ctx.rules.find('accessory', '', name) : undefined;
		if (!rec) continue;
		const own = childNode(entry, 'mount');
		const mount = own ? (textOf(rec.node, 'mount') ?? '') : 'Internal';
		const extra =
			own && childNode(entry, 'extramount') ? (textOf(rec.node, 'extramount') ?? '') : 'None';
		const rating = Math.trunc(Number(textOf(entry, 'rating') ?? 0)) || 0;
		out.push(accessory(rec, mount, extra, rating, useGear(entry, ctx), ctx));
	}
	return out;
}

/**
 * The accessories a vehicle's weapon entry adds. Port of Weapon.cs:
 * AddIncludedWeaponAccessoriesAsync: the entry's <mount> (default Internal), <extramount>
 * (default None) and <rating>, at no cost.
 */
function entryAccessories(entry: XmlNodeJson | undefined, ctx: IncludedContext): Accessory[] {
	const out: Accessory[] = [];
	for (const a of childNodes(childNode(entry, 'accessories'), 'accessory')) {
		const name = textOf(a, 'name');
		const rec = name ? ctx.rules.find('accessory', '', name) : undefined;
		if (!rec) continue;
		out.push(
			accessory(
				rec,
				textOf(a, 'mount') ?? 'Internal',
				textOf(a, 'extramount') ?? 'None',
				Math.trunc(numberOf(a, 'rating')) || 0,
				useGear(a, ctx),
				ctx
			)
		);
	}
	return out;
}

/**
 * The accessories and underbarrel weapons a weapon comes with. Port of Weapon.cs: CreateCore
 * (accessories and <underbarrels>). Underbarrel weapons come with their own parts and cost nothing.
 * CHUMMER: the <addweapon> weapons (the HK XM30's barrels and the like) are not added: Chummer
 * links them to the weapon by ParentID, which the document does not keep for weapons.
 */
export function includedWeaponParts(
	node: XmlNodeJson | undefined,
	ctx: IncludedContext
): Pick<Weapon, 'accessories' | 'underbarrel'> {
	const underbarrel: Weapon[] = [];
	for (const u of childNode(node, 'underbarrels')?.c ?? []) {
		const rec = u.t ? ctx.rules.find('weapon', '', u.t.trim()) : undefined;
		if (rec) underbarrel.push(includedWeapon(rec, ctx));
	}
	return { accessories: weaponAccessories(node, ctx), underbarrel };
}

/** A weapon that comes with another item, at no cost, with its own included parts. */
export function includedWeapon(rec: DataRecord, ctx: IncludedContext): Weapon {
	return {
		...recordFields(rec, ctx.newId),
		equipped: true,
		includedInParent: true,
		wirelessOn: false,
		...includedWeaponParts(rec.node, ctx),
		clips: [],
		activeClip: 0
	};
}

const mountRecord = (rules: RulesIndex, name: string, category: string) =>
	(rules.bundle.files['vehicles.xml']?.weaponmounts ?? []).find(
		(r) => r.category === category && (r.name === name || r.id.toLowerCase() === name.toLowerCase())
	);

interface BuiltInMount {
	mount: WeaponMount;
	/** <weaponcategories> of the size record (WeaponMount.AllowedWeaponCategories). */
	categories: string;
	/** <allowedweapons> of the vehicle's entry. */
	allowedWeapons: string;
	capacity: number;
}

/**
 * Port of WeaponMount.cs: CreateByName: the size record (category Size), then the flexibility,
 * control and visibility options, and the entry's <mods><mod> from weaponmountmods, all
 * included in the vehicle.
 */
function builtInMount(entry: XmlNodeJson, ctx: IncludedContext): BuiltInMount | undefined {
	const size = textOf(entry, 'size');
	const rec = size ? mountRecord(ctx.rules, size, 'Size') : undefined;
	if (!rec) return undefined;
	const options: WeaponMount['options'] = [];
	for (const [field, category] of [
		['flexibility', 'Flexibility'],
		['control', 'Control'],
		['visibility', 'Visibility']
	] as const) {
		const name = textOf(entry, field);
		const o = name ? mountRecord(ctx.rules, name, category) : undefined;
		if (o) options.push({ sourceId: o.id.toLowerCase(), name: o.name });
	}
	const mods: VehicleMod[] = [];
	for (const m of childNodes(childNode(entry, 'mods'), 'mod')) {
		const name = m.t?.trim() ?? '';
		const modRec = (ctx.rules.bundle.files['vehicles.xml']?.weaponmountmods ?? []).find(
			(r) => r.name === name || r.id.toLowerCase() === name.toLowerCase()
		);
		if (!modRec) continue;
		mods.push({
			...recordFields(modRec, ctx.newId),
			rating: 0,
			includedInParent: true,
			equipped: true,
			weapons: [],
			cyberware: []
		});
	}
	return {
		mount: {
			...recordFields(rec, ctx.newId),
			includedInParent: true,
			options,
			weapons: [],
			mods
		},
		categories: textOf(rec.node, 'weaponcategories') ?? '',
		allowedWeapons: textOf(entry, 'allowedweapons') ?? '',
		capacity: numberOf(rec.node, 'weaponcapacity', 1)
	};
}

/**
 * The weapon mounts and weapons a vehicle comes with. Port of Vehicle.cs: Create: each
 * <weaponmounts><weaponmount>, then each <weapons><weapon>, free, with its included parts and
 * the entry's accessories. A weapon goes in the first mount that is not full and takes its size
 * category or its name (or takes any weapon), else in the first mod named "Weapon Mount" or whose
 * weaponmountcategories take it, preferring one with no weapon yet.
 * CHUMMER: the category tests are substring tests on the comma-separated lists, as in Chummer,
 * and a weapon with nowhere to go is dropped, as Chummer does.
 */
export function vehicleWeapons(
	node: XmlNodeJson,
	mods: VehicleMod[],
	ctx: IncludedContext
): WeaponMount[] {
	const mounts: BuiltInMount[] = [];
	for (const entry of childNodes(childNode(node, 'weaponmounts'), 'weaponmount')) {
		const m = builtInMount(entry, ctx);
		if (m) mounts.push(m);
	}
	const modCategories = (m: VehicleMod) =>
		textOf(ctx.rules.find('vehicleMod', m.sourceId, m.name)?.node, 'weaponmountcategories') ?? '';
	for (const entry of childNodes(childNode(node, 'weapons'), 'weapon')) {
		const name = textOf(entry, 'name');
		const rec = name ? ctx.rules.find('weapon', '', name) : undefined;
		if (!rec) continue;
		const weapon = includedWeapon(rec, ctx);
		weapon.accessories.push(...entryAccessories(entry, ctx));
		const size = textOf(rec.node, 'sizecategory')?.trim() || rec.category || '';
		const mount = mounts.find(
			(m) =>
				m.mount.weapons.length < m.capacity &&
				(m.categories.includes(size) || m.allowedWeapons.includes(weapon.name) || !m.categories)
		);
		if (mount) {
			mount.mount.weapons.push(weapon);
			continue;
		}
		const takes = (m: VehicleMod) => {
			const c = modCategories(m);
			return m.name.includes('Weapon Mount') || (!!c && c.includes(size));
		};
		const mod =
			mods.find((m) => m.name.includes('Weapon Mount') || (takes(m) && !m.weapons.length)) ??
			mods.find(takes);
		mod?.weapons.push(weapon);
	}
	return mounts.map((m) => m.mount);
}
