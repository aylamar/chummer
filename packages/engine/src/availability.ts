// SPDX-License-Identifier: GPL-3.0-or-later
// How rare the items a character owns are, with their parts and grades, and which of them are too
// rare for a new character.
// Port of TotalAvailTuple and CheckRestrictedGear in Chummer/Backend/Equipment: Gear.cs, Armor.cs,
// ArmorMod.cs, Weapon.cs, WeaponAccessory.cs, Cyberware.cs, Vehicle.cs, VehicleMod.cs and
// WeaponMount.cs.
import {
	formatAvailability,
	parseAvailability,
	standardRound,
	type Availability,
	type Scope
} from '@chummer/expr';
import { numberOf, textOf, type ItemKind } from '@chummer/data';
import type { Character, Cyberware, Gear, Weapon } from './character.ts';
import { considered, valueOf } from './improvement.ts';
import {
	gradeRecord,
	isLimbWare,
	itemRecord,
	vehicleTokens,
	wareRating,
	type ItemCostContext
} from './item-costs.ts';
import { visitEquipment, type OwnedItem } from './items.ts';

/** An owned item with what is in or on it. */
interface Item {
	kind: ItemKind;
	it: OwnedItem & { equipped?: boolean };
	parts: Item[];
	parent?: Item;
}

const isWare = (x: Item) => x.kind === 'cyberware' || x.kind === 'bioware';

/** Everything the character owns, in the order of visitEquipment. */
function itemTree(doc: Character): Item[] {
	const roots: Item[] = [];
	const byItem = new Map<OwnedItem, Item>();
	visitEquipment(doc, (kind, it, parent) => {
		const above = parent && byItem.get(parent.it);
		const item: Item = { kind, it, parts: [] };
		byItem.set(it, item);
		// Loaded rounds are gear of the character, which the weapon only points at (Clip.cs).
		if (above && !(kind === 'gear' && above.kind === 'weapon')) {
			item.parent = above;
			above.parts.push(item);
		} else roots.push(item);
	});
	return roots;
}

/** Whether a part's availability can count towards the item it is in (TotalAvailTuple's loops). */
function countsForParent({ kind, it }: Item, parent: Item): boolean {
	if (it.includedInParent) return false;
	// CHUMMER: WeaponMount.cs counts the mount's options and mods, but not its weapons.
	if (kind === 'weapon' && parent.kind === 'weaponMount') return false;
	const checksEquipped =
		kind === 'accessory' ||
		kind === 'vehicleMod' ||
		(kind === 'weapon' && parent.kind === 'vehicle');
	return !checksEquipped || it.equipped !== false;
}

/** The values an availability may name, and the rating it is worked out at. */
function valuesFor(item: Item, ctx: ItemCostContext): { rating: number; scope: Scope } {
	const above = (test: (x: Item) => boolean) => {
		let x = item.parent;
		while (x && !test(x)) x = x.parent;
		return x?.it;
	};
	let rating = item.it.rating ?? 0;
	let tokens: Record<string, number> = {};
	if (isWare(item)) {
		const limb = above((x) => isWare(x) && isLimbWare(x.it as Cyberware, ctx));
		const w = wareRating(item.it as Cyberware, ctx, limb as Cyberware | undefined);
		rating = w.rating;
		tokens = { MinRating: w.minRating() };
	} else if (item.kind === 'vehicleMod' || item.kind === 'weaponMount') {
		const vehicle = above((x) => x.kind === 'vehicle') as Character['vehicles'][number] | undefined;
		if (vehicle)
			tokens = vehicleTokens(
				vehicle,
				ctx,
				item.it as Character['vehicles'][number]['mods'][number]
			);
	}
	return {
		rating,
		scope: (name) =>
			tokens[name] ?? (/^[A-Z]{3}$/.test(name) ? (ctx.attributeTotal?.(name) ?? 0) : undefined)
	};
}

const orGear = / or Gear$/i;

/**
 * An item's availability with its grade and the parts that add to it ("+2"), and whether it is
 * itself such a part. Its letter is the worst of its own and its parts'. Port of TotalAvailTuple.
 */
function totalAvailability(item: Item, ctx: ItemCostContext): Availability {
	const { it, kind } = item;
	const node = itemRecord(ctx.rules, kind, it);
	const text = (textOf(node, 'avail') ?? '').replace(orGear, '');
	const { rating, scope } = valuesFor(item, ctx);
	const { addToParent, suffix: own } = parseAvailability(text, rating, scope);
	let suffix = own;
	let bonus = standardRound(
		valueOf(ctx.improvements ?? [], 'Availability', {
			improvedName: it.sourceId || textOf(node, 'id'),
			includeNonImproved: true
		}).value
	);
	// Cyberware.cs: a part that adds to its parent does not count its own grade.
	if (isWare(item) && !addToParent)
		bonus += numberOf(gradeRecord(it as Cyberware, ctx.rules), 'avail', 0);
	for (const part of item.parts) {
		if (!countsForParent(part, item)) continue;
		const total = totalAvailability(part, ctx);
		if (total.suffix === 'F' || !suffix) suffix = total.suffix;
		// WeaponMount.cs: a mount's options always add to it, with or without a "+".
		if (total.addToParent || (kind === 'weaponMount' && part.kind === 'weaponMount'))
			bonus += total.value;
	}
	return { value: parseAvailability(text, rating, scope, bonus).value, suffix, addToParent };
}

/**
 * How rare an item the character owns is with its grade and parts, as Chummer shows it: "12R", or
 * "+2" for a part that adds to what it is in. Undefined when there is no such item.
 */
export function itemAvailability(
	doc: Character,
	id: string,
	ctx: ItemCostContext
): string | undefined {
	const find = (list: readonly Item[]): Item | undefined => {
		for (const x of list) {
			const hit = x.it.id === id ? x : find(x.parts);
			if (hit) return hit;
		}
		return undefined;
	};
	const item = find(itemTree(doc));
	return item && formatAvailability(totalAvailability(item, ctx));
}

/** The gear that an item with an availability of "12R or Gear" is as rare as. */
function rarestGear(item: Item, ctx: ItemCostContext) {
	if (
		!isWare(item) ||
		!orGear.test(textOf(itemRecord(ctx.rules, item.kind, item.it), 'avail') ?? '')
	)
		return undefined;
	let rarest: { part: Item; value: number } | undefined;
	for (const part of item.parts) {
		if (part.kind !== 'gear') continue;
		const { value } = totalAvailability(part, ctx);
		if (!rarest || value > rarest.value) rarest = { part, value };
	}
	return rarest;
}

/** Whether CheckRestrictedGear looks at the item itself; its parts are looked at either way. */
const isChecked = ({ kind, it }: Item) =>
	!it.includedInParent && !(kind === 'weapon' && (it as Weapon).cyberwareId);

/**
 * The names of the items that are rarer than a new character may own, without those that the
 * Restricted Gear quality allows. Port of CheckRestrictedGear.
 */
export function tooRareItems(doc: Character, limit: number, ctx: ItemCostContext): string[] {
	// How many items up to each availability Restricted Gear still allows.
	const allowed = new Map<number, number>();
	for (const i of considered(ctx.improvements ?? [], 'RestrictedGear', {})) {
		const upTo = standardRound(i.value);
		allowed.set(upTo, (allowed.get(upTo) ?? 0) + i.rating);
	}
	/** Use up Restricted Gear for this many of an item. Returns how many are left over. */
	const useUp = (availability: number, count: number): number => {
		const upTo = Math.min(...[...allowed.keys()].filter((n) => n >= availability));
		const left = allowed.get(upTo) ?? 0;
		if (left >= count) {
			allowed.set(upTo, left - count);
			return 0;
		}
		allowed.delete(upTo);
		return count - left;
	};

	const rounds = new Map<OwnedItem, number>();
	const loaded = (w: Weapon) => {
		for (const c of w.clips) if (c.ammo) rounds.set(c.ammo, c.rounds);
	};
	visitEquipment(doc, (kind, it) => kind === 'weapon' && loaded(it as Weapon));

	const names = new Set<string>();
	const check = (item: Item) => {
		const { kind, it } = item;
		const instead = isChecked(item) ? rarestGear(item, ctx) : undefined;
		if (isChecked(item)) {
			const total = totalAvailability(item, ctx);
			const value = instead?.value ?? total.value;
			const count =
				kind === 'gear' ? standardRound(rounds.get(it) ?? (it as unknown as Gear).qty) : 1;
			if (!total.addToParent && value > limit && useUp(value, count) > 0) {
				const grade = isWare(item) ? (it as Cyberware) : undefined;
				const showGrade = grade && numberOf(gradeRecord(grade, ctx.rules), 'avail', 0) !== 0;
				names.add(showGrade ? `${it.name} (${grade.grade})` : it.name);
			}
		}
		for (const part of item.parts) {
			// CHUMMER: WeaponMount.cs checks the mount's weapons and options, but not its mods.
			if (part === instead?.part || (part.kind === 'vehicleMod' && kind === 'weaponMount'))
				continue;
			check(part);
		}
	};
	for (const item of itemTree(doc)) check(item);
	return [...names];
}
