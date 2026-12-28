// SPDX-License-Identifier: GPL-3.0-or-later
// Nuyen cost of the items a character owns, with the parent values their cost expressions refer
// to (Weapon Cost, Armor Cost, Gear Cost, Parent Cost, Body and so on).
// Port of the TotalCost and OwnCost properties of Chummer/Backend/Equipment: Gear.cs,
// Cyberware.cs, Weapon.cs, WeaponAccessory.cs, Armor.cs, ArmorMod.cs, Vehicle.cs, VehicleMod.cs
// and WeaponMount.cs.
import { evaluate, processFixedValues } from '@chummer/expr';
import {
	childNode,
	numberOf,
	textOf,
	type ItemKind,
	type RulesIndex,
	type XmlNodeJson
} from '@chummer/data';
import type { Character, Cyberware, Gear, Weapon } from './character.ts';
import { valueOf, type Improvement } from './improvement.ts';
import { wareKind } from './items.ts';
import { vehicleStats } from './vehicles.ts';

export interface ItemCostContext {
	rules: RulesIndex;
	improvements?: readonly Improvement[];
	/** Attribute totals for {STR} and the like in a cost. Unknown attributes count 0. */
	attributeTotal?: (abbrev: string) => number;
	/** Attribute maximums for {STRMaximum} and the like (TotalMaximum). */
	attributeMaximum?: (abbrev: string) => number;
}

type Item = { name: string; sourceId?: string; snapshot?: unknown; cost?: string };

/** The data record of an item, or the copy saved with it when the ruleset no longer has it. */
export function itemRecord(rules: RulesIndex, kind: ItemKind, it: Item): XmlNodeJson | undefined {
	return (rules.find(kind, it.sourceId ?? '', it.name)?.node ??
		(it.snapshot as XmlNodeJson | undefined)) as XmlNodeJson | undefined;
}

/**
 * The <cost> text of an item. A Variable(min-max) cost is the value picked when the item was
 * bought, which Chummer saves on the item; without one it is the lowest value.
 */
export function costText(rules: RulesIndex, kind: ItemKind, it: Item): string {
	const text = textOf(itemRecord(rules, kind, it), 'cost') ?? '';
	// An imported item keeps the price Chummer saved (each item's Load reads <cost>).
	if (!text.startsWith('Variable(')) return it.cost ?? text;
	const saved = it.cost ?? textOf(it.snapshot as XmlNodeJson | undefined, 'cost');
	if (saved && !saved.startsWith('Variable(') && Number.isFinite(Number(saved))) return saved;
	return text.replace(/^Variable\((\d+(?:\.\d+)?)-[^)]*\)$/, '$1');
}

/**
 * Evaluate a cost: FixedValues by rating, a leading "+" dropped, then the expression with the
 * given token values. Port of the items' ProcessRatingStringAsDec: an expression Chummer cannot
 * evaluate costs 0.
 */
export function evaluateCost(
	text: string | undefined,
	rating: number,
	tokens: Tokens = {},
	ctx?: Pick<ItemCostContext, 'attributeTotal'>
): number {
	if (!text) return 0;
	const t = processFixedValues(text, rating).trim().replace(/^\+/, '');
	if (!t) return 0;
	const n = Number(t);
	if (Number.isFinite(n)) return n;
	try {
		return evaluate(t, (name) => {
			if (name === 'Rating') return rating;
			if (name in tokens) {
				const v = tokens[name];
				return typeof v === 'function' ? v() : v;
			}
			if (/^[A-Z]{3}$/.test(name) || /^[A-Z]{3}Unaug$/.test(name))
				return ctx?.attributeTotal?.(name.replace(/Unaug$/, '')) ?? 0;
			return undefined;
		});
	} catch {
		return 0;
	}
}

/** Token values; a function is only called when the cost names the token. */
export type Tokens = Record<string, number | (() => number)>;

const discount = (it: { discounted?: boolean }) => (it.discounted ? 0.9 : 1);

/** Which items to count: all, only stolen ones, or all but stolen ones (CalculatedStolenTotalCost). */
export type StolenFilter = 'only' | 'exclude' | undefined;
const counts = (it: { stolen?: boolean }, stolen: StolenFilter) =>
	!stolen || !!it.stolen === (stolen === 'only');

/** Port of Gear.cs: OwnCostPreMultipliers. Gear that came with its parent costs nothing. */
export function gearOwnCost(
	g: Gear,
	ctx: ItemCostContext,
	parent?: Gear | { rating: number }
): number {
	if (g.includedInParent) return 0;
	const parentGear = parent && 'children' in parent ? (parent as Gear) : undefined;
	const tokens: Tokens = {
		'Parent Rating': parent?.rating ?? 0,
		'Parent Cost': () => (parentGear ? gearOwnCost(parentGear, ctx) : 0),
		'Gear Cost': () => (parentGear ? gearCalculatedCost(parentGear, ctx) : 0),
		'Children Cost': () => g.children.reduce((n, c) => n + gearCalculatedCost(c, ctx, g), 0),
		MinRating: () => numberOf(itemRecord(ctx.rules, 'gear', g), 'minrating', 0)
	};
	return evaluateCost(costText(ctx.rules, 'gear', g), g.rating, tokens, ctx) * discount(g);
}

const costFor = (g: Gear, ctx: ItemCostContext) =>
	numberOf(itemRecord(ctx.rules, 'gear', g), 'costfor', 1) || 1;

/** Port of Gear.cs: CalculatedCost: the cost of the units bought, without children. */
export function gearCalculatedCost(g: Gear, ctx: ItemCostContext, parent?: Gear): number {
	return (gearOwnCost(g, ctx, parent) * g.qty) / costFor(g, ctx);
}

/**
 * Port of Gear.cs: TotalCost and CalculatedStolenTotalCost: the units bought (per <costfor>) plus
 * the children, which are bought once for each unit.
 */
export function gearTotalCost(
	g: Gear,
	ctx: ItemCostContext,
	parent?: Gear | { rating: number },
	stolen?: StolenFilter
): number {
	const children = g.children.reduce((n, c) => n + gearTotalCost(c, ctx, g, stolen), 0);
	const own = counts(g, stolen) ? (gearOwnCost(g, ctx, parent) * g.qty) / costFor(g, ctx) : 0;
	return own + children * g.qty;
}

/** The record of a piece of ware's grade. */
export const gradeRecord = (w: Cyberware, rules: RulesIndex) =>
	rules.find(w.kind === 'Bioware' ? 'biowareGrade' : 'cyberwareGrade', '', w.grade)?.node;

const gradeCostMultiplier = (w: Cyberware, rules: RulesIndex): number =>
	numberOf(gradeRecord(w, rules), 'cost', 1);

/**
 * The rating a piece of ware counts at and its lowest rating, which its cost and availability may
 * name. Port of Cyberware.GetRating: the rating is kept between MinRating and MaxRating, so a
 * customized limb attribute saved above the character's maximum ({AGIMaximum}) counts as the
 * maximum. `limb` is the cyberlimb it is in, if any.
 */
export function wareRating(w: Cyberware, ctx: ItemCostContext, limb?: Cyberware) {
	const node = itemRecord(ctx.rules, wareKind(w), w);
	const limbMin = limbMinimum(w, ctx, limb);
	const bounds: Tokens = {
		STRMinimum: () => limbMin('minstrength'),
		AGIMinimum: () => limbMin('minagility'),
		STRMaximum: () => ctx.attributeMaximum?.('STR') ?? 0,
		AGIMaximum: () => ctx.attributeMaximum?.('AGI') ?? 0
	};
	const bound = (key: string) =>
		Math.trunc(evaluateCost(textOf(node, key)?.replace(/[{}]/g, ''), w.rating, bounds, ctx));
	const minRating = () => bound('minrating');
	let rating = w.rating;
	if (ctx.attributeMaximum && /\{(STR|AGI)Maximum\}/.test(textOf(node, 'rating') ?? ''))
		rating = Math.max(Math.min(rating, bound('rating')), minRating());
	return { rating, minRating };
}

/** The lowest STR or AGI of the cyberlimb that a piece of ware is or is in; 0 outside a limb. */
function limbMinimum(w: Cyberware, ctx: ItemCostContext, limb?: Cyberware) {
	const inLimb = limb ?? (isLimbWare(w, ctx) ? w : undefined);
	const node = inLimb && itemRecord(ctx.rules, wareKind(inLimb), inLimb);
	return (key: 'minstrength' | 'minagility') => (inLimb ? numberOf(node, key, 3) : 0);
}

/** Port of Cyberware.cs: ProcessCostExpression and CalculatedOwnCostPreMultipliers. */
export function wareOwnCostPreMultipliers(
	w: Cyberware,
	ctx: ItemCostContext,
	parent?: Cyberware,
	limb?: Cyberware
): number {
	if (w.includedInParent) return 0;
	const text = costText(ctx.rules, wareKind(w), w).replace(/^\*/, '');
	const limbMin = limbMinimum(w, ctx, limb);
	const { rating, minRating } = wareRating(w, ctx, limb);
	const gearCost = (list: Gear[]) => list.reduce((n, g) => n + gearCalculatedCost(g, ctx), 0);
	const tokens: Tokens = {
		'Parent Cost': () => (parent ? wareOwnCostPreMultipliers(parent, ctx) : 0),
		'Parent Gear Cost': () => (parent ? gearCost(parent.gear) : 0),
		'Gear Cost': () => gearCost(w.gear),
		'Children Cost': () =>
			w.children.reduce(
				(n, c) => n + wareTotalCost(c, ctx, gradeCostMultiplier(w, ctx.rules), w),
				0
			),
		STRMinimum: () => limbMin('minstrength'),
		AGIMinimum: () => limbMin('minagility'),
		MinRating: minRating
	};
	return evaluateCost(text, rating, tokens, ctx);
}

/** Port of Cyberware.cs: the Category == "Cyberlimb" || IsLimb test (a <limbslot> item). */
export function isLimbWare(w: Cyberware, ctx: ItemCostContext): boolean {
	const node = itemRecord(ctx.rules, wareKind(w), w);
	return (w.category ?? textOf(node, 'category')) === 'Cyberlimb' || !!textOf(node, 'limbslot');
}

/**
 * Port of Cyberware.cs: CalculatedTotalCostWithoutModifiers: the item's cost times its grade's
 * multiplier, with the black market discount and Genetech cost multipliers; children at the
 * parent's grade (a "*N" child cost multiplies the parent's base cost instead; "[*]" capacity
 * children are skipped), then gear plugins.
 */
export function wareTotalCost(
	w: Cyberware,
	ctx: ItemCostContext,
	gradeMultiplier = gradeCostMultiplier(w, ctx.rules),
	parent?: Cyberware,
	stolen?: StolenFilter,
	limb?: Cyberware
): number {
	const kind = wareKind(w);
	const node = itemRecord(ctx.rules, kind, w);
	const base = wareOwnCostPreMultipliers(w, ctx, parent, limb);
	const childLimb = isLimbWare(w, ctx) ? w : limb;
	let total = 0;
	if (counts(w, stolen)) {
		total = base * gradeMultiplier * discount(w);
		if (childNode(node, 'isgeneware') !== undefined) {
			const used = valueOf(ctx.improvements ?? [], 'GenetechCostMultiplier').used;
			if (used.length) total *= used.reduce((m, i) => m - (1 - i.value / 100), 1);
		}
	}
	for (const c of w.children) {
		const childNode_ = itemRecord(ctx.rules, wareKind(c), c);
		if (textOf(childNode_, 'capacity') === '[*]') continue;
		const childCost = costText(ctx.rules, wareKind(c), c);
		if (childCost.startsWith('*') && !c.includedInParent) {
			if (!counts(c, stolen)) continue;
			const factor = evaluateCost(childCost.slice(1), c.rating, {}, ctx);
			total += base * (factor - 1) * discount(c);
		} else total += wareTotalCost(c, ctx, gradeMultiplier, w, stolen, childLimb);
	}
	for (const g of w.gear) total += gearTotalCost(g, ctx, w, stolen);
	return total;
}

/** Port of Weapon.cs: AccessoryMultiplier: the sum of the accessory cost multipliers other than 1. */
function accessoryMultiplier(w: Weapon, ctx: ItemCostContext): number {
	let n = 0;
	for (const a of w.accessories) {
		if (!a.equipped) continue;
		const m = numberOf(itemRecord(ctx.rules, 'accessory', a), 'accessorycostmultiplier', 1);
		if (m !== 1) n += m;
	}
	return n || 1;
}

/**
 * Port of Weapon.cs: OwnCost. Weapons a gear item added (grenades and the like) are paid through
 * the gear; a cyberweapon with no cost is a placeholder for its implant.
 */
export function weaponOwnCost(w: Weapon, ctx: ItemCostContext): number {
	if (w.includedInParent) return 0;
	const node = itemRecord(ctx.rules, 'weapon', w);
	if ((w.category ?? textOf(node, 'category')) === 'Gear') return 0;
	return evaluateCost(costText(ctx.rules, 'weapon', w), 0, {}, ctx) * discount(w);
}

type Accessory = Weapon['accessories'][number];

/** Port of WeaponAccessory.cs: OwnCost, with the weapon's cost and rating as tokens. */
export function accessoryOwnCost(a: Accessory, w: Weapon, ctx: ItemCostContext): number {
	if (a.includedInParent) return 0;
	const weaponCost = () => weaponOwnCost(w, ctx);
	const others = () =>
		w.accessories
			.filter((x) => x !== a && x.equipped && !x.includedInParent)
			.reduce((n, x) => n + accessoryOwnCost(x, w, ctx), 0);
	const tokens: Tokens = {
		'Weapon Cost': weaponCost,
		'Weapon Total Cost': () => weaponCost() + others(),
		'Parent Rating': 0,
		'Weapon Rating': 0
	};
	return (
		evaluateCost(costText(ctx.rules, 'accessory', a), a.rating, tokens, ctx) *
		discount(a) *
		accessoryMultiplier(w, ctx)
	);
}

/** Port of Weapon.cs: TotalCost: the weapon, its accessories and their gear, and underbarrels. */
export function weaponTotalCost(w: Weapon, ctx: ItemCostContext, stolen?: StolenFilter): number {
	let total = counts(w, stolen) ? weaponOwnCost(w, ctx) : 0;
	for (const a of w.accessories) {
		if (counts(a, stolen)) total += accessoryOwnCost(a, w, ctx);
		for (const g of a.gear) total += gearTotalCost(g, ctx, a, stolen);
	}
	for (const u of w.underbarrel) total += weaponTotalCost(u, ctx, stolen);
	return total;
}

type Armor = Character['armor'][number];

/** Port of Armor.cs: OwnCost. */
export function armorOwnCost(a: Armor, ctx: ItemCostContext): number {
	return evaluateCost(costText(ctx.rules, 'armor', a), a.rating, {}, ctx) * discount(a);
}

/** Port of Armor.cs: TotalCost: the armor, its mods (Armor Cost is the armor's own cost) and gear. */
export function armorTotalCost(a: Armor, ctx: ItemCostContext, stolen?: StolenFilter): number {
	const own = armorOwnCost(a, ctx);
	let total = counts(a, stolen) ? own : 0;
	for (const m of a.mods) {
		if (!m.includedInParent && counts(m, stolen))
			total +=
				evaluateCost(costText(ctx.rules, 'armorMod', m), m.rating, { 'Armor Cost': own }, ctx) *
				discount(m);
		for (const g of m.gear) total += gearTotalCost(g, ctx, m, stolen);
	}
	for (const g of a.gear) total += gearTotalCost(g, ctx, a, stolen);
	return total;
}

type Vehicle = Character['vehicles'][number];
type VehicleMod = Vehicle['mods'][number];

/** Port of Vehicle.cs: DoesDealerConnectionCurrentlyApply. */
function dealerConnection(category: string, improvements: readonly Improvement[]): boolean {
	let unique: string | undefined;
	if (category.startsWith('Drones')) unique = 'Drones';
	else if (['Fixed-Wing Aircraft', 'LTAV', 'Rotorcraft', 'VTOL/VSTOL'].includes(category))
		unique = 'Aircraft';
	else if (['Boats', 'Submarines'].includes(category)) unique = 'Watercraft';
	else if (
		['Bikes', 'Cars', 'Trucks', 'Municipal/Construction', 'Corpsec/Police/Military'].includes(
			category
		)
	)
		unique = 'Groundcraft';
	return (
		!!unique &&
		improvements.some((i) => i.enabled && i.type === 'DealerConnection' && i.uniqueName === unique)
	);
}

/**
 * The vehicle values a mod's cost may name: Body is the total without the mod itself (at least
 * 0.5), Speed, Handling and Acceleration the base values. Port of Vehicle.ProcessAttributesInXPath.
 */
export function vehicleTokens(v: Vehicle, ctx: ItemCostContext, exclude?: VehicleMod) {
	const node = itemRecord(ctx.rules, 'vehicle', v);
	const category = v.category ?? textOf(node, 'category') ?? '';
	const st = vehicleStats({
		category,
		node,
		mods: v.mods
			.filter((m) => m !== exclude)
			.map((m) => ({
				name: m.name,
				rating: m.rating,
				equipped: m.equipped,
				includedInParent: m.includedInParent,
				node: itemRecord(ctx.rules, 'vehicleMod', m)
			})),
		gear: [],
		physicalCMFilled: 0,
		matrixCMFilled: 0
	});
	const first = (s: string | undefined) => Number((s ?? '0').split('/')[0]) || 0;
	const body = exclude && st.body === 0 ? 0.5 : st.body;
	return {
		Body: body,
		BodyTotal: body,
		BodyBase: numberOf(node, 'body', 0),
		Speed: first(textOf(node, 'speed')),
		Handling: first(textOf(node, 'handling')),
		Acceleration: first(textOf(node, 'accel')),
		Accel: first(textOf(node, 'accel')),
		Armor: st.armor,
		Pilot: st.pilot,
		Sensor: st.sensor,
		Seats: st.seats
	};
}

/** Port of VehicleMod.cs: OwnCost. */
export function vehicleModOwnCost(m: VehicleMod, v: Vehicle, ctx: ItemCostContext): number {
	if (m.includedInParent) return 0;
	// Port of Vehicle.ProcessAttributesInXPath: Vehicle Cost, Parent Cost and Cost are the
	// vehicle's OwnCost (Off-Road Suspension costs a quarter of it).
	const own = () => vehicleOwnCost(v, ctx);
	const tokens = {
		...vehicleTokens(v, ctx, m),
		'Vehicle Cost': own,
		'Parent Cost': own,
		Cost: own
	};
	return evaluateCost(costText(ctx.rules, 'vehicleMod', m), m.rating, tokens, ctx) * discount(m);
}

function vehicleModTotalCost(
	m: VehicleMod,
	v: Vehicle,
	ctx: ItemCostContext,
	stolen?: StolenFilter
): number {
	let total = counts(m, stolen) ? vehicleModOwnCost(m, v, ctx) : 0;
	for (const w of m.weapons) total += weaponTotalCost(w, ctx, stolen);
	for (const c of m.cyberware) total += wareTotalCost(c, ctx, undefined, undefined, stolen);
	return total;
}

/** Port of Vehicle.cs: OwnCost, with the black market and Dealer Connection discounts. */
export function vehicleOwnCost(v: Vehicle, ctx: ItemCostContext): number {
	const node = itemRecord(ctx.rules, 'vehicle', v);
	const category = v.category ?? textOf(node, 'category') ?? '';
	let cost = evaluateCost(costText(ctx.rules, 'vehicle', v), 0, {}, ctx) * discount(v);
	if (dealerConnection(category, ctx.improvements ?? [])) cost *= 0.9;
	return cost;
}

/**
 * Port of Vehicle.cs: TotalCost: the vehicle, its mods (with their weapons and ware), weapon
 * mounts (their own cost and options unless included, then their weapons and mods), weapons
 * fitted directly and gear.
 */
export function vehicleTotalCost(v: Vehicle, ctx: ItemCostContext, stolen?: StolenFilter): number {
	let total = counts(v, stolen) ? vehicleOwnCost(v, ctx) : 0;
	for (const m of v.mods) total += vehicleModTotalCost(m, v, ctx, stolen);
	for (const wm of v.weaponMounts ?? []) {
		if (!wm.includedInParent && counts(wm, stolen)) {
			const tokens = vehicleTokens(v, ctx);
			total += evaluateCost(costText(ctx.rules, 'weaponMount', wm), 0, tokens, ctx);
			let options = 0;
			for (const o of wm.options) {
				const rec = ctx.rules.find('weaponMount', o.sourceId, o.name)?.node;
				options += evaluateCost(textOf(rec, 'cost'), 0, tokens, ctx);
			}
			total += options * discount(wm);
		}
		for (const w of wm.weapons) total += weaponTotalCost(w, ctx, stolen);
		for (const m of wm.mods) total += vehicleModTotalCost(m, v, ctx, stolen);
	}
	for (const w of v.weapons) total += weaponTotalCost(w, ctx, stolen);
	for (const g of v.gear) total += gearTotalCost(g, ctx, undefined, stolen);
	return total;
}

/**
 * What each bought item costs, by id. An item's price includes what is fitted to it, and a fitted
 * item's price is what taking it out would save, so grade and accessory multipliers count.
 */
export function itemPrices(doc: Character, ctx: ItemCostContext): Record<string, number> {
	const out: Record<string, number> = {};
	const round = (n: number) => Math.round(n * 100) / 100;
	const price = <T extends { id: string }, C extends { id: string; includedInParent?: boolean }>(
		item: T,
		total: (item: T) => number,
		parts: readonly C[],
		without: (item: T, parts: C[]) => T
	) => {
		const all = total(item);
		out[item.id] = round(all);
		for (const c of parts) {
			if (c.includedInParent) continue;
			out[c.id] = round(
				all -
					total(
						without(
							item,
							[...parts].filter((x) => x !== c)
						)
					)
			);
		}
	};
	for (const g of doc.gear)
		price(
			g,
			(x) => gearTotalCost(x, ctx),
			g.children,
			(x, children) => ({ ...x, children })
		);
	for (const w of doc.cyberware)
		price(
			w,
			(x) => wareTotalCost(x, ctx),
			w.children,
			(x, children) => ({ ...x, children })
		);
	for (const w of doc.weapons)
		price(
			w,
			(x) => weaponTotalCost(x, ctx),
			w.accessories,
			(x, accessories) => ({ ...x, accessories })
		);
	for (const a of doc.armor)
		price(
			a,
			(x) => armorTotalCost(x, ctx),
			a.mods,
			(x, mods) => ({ ...x, mods })
		);
	for (const v of doc.vehicles)
		price(
			v,
			(x) => vehicleTotalCost(x, ctx),
			v.mods,
			(x, mods) => ({ ...x, mods })
		);
	return out;
}
