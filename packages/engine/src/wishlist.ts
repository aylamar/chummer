// SPDX-License-Identifier: GPL-3.0-or-later
// The wishlist: things a character may buy later. Ticked ones make up a plan, which is priced and
// tried out on a copy of the character with the same rules that buy it. Not a port: Chummer has no
// wishlist (its issue 4411 asks for one), and the .chum5 export leaves it out. The same goes for
// orders: wishes that are paid for, and become items once they arrive.
import type { RulesIndex } from '@chummer/data';
import {
	applyCareerCommand,
	dropOrder,
	NUYEN_UNDO,
	purchase,
	spend,
	type AnyCommand,
	type CareerContext
} from './career.ts';
import { itemAvailability } from './availability.ts';
import { overCapacity, vehicleSlots } from './capacity.ts';
import { wish as wishSchema, type Character } from './character.ts';
import { collectImprovements } from './collect.ts';
import { arrivalDay } from './delivery.ts';
import {
	applyCommand,
	CommandError,
	purchaseChoices,
	type Command,
	type ListKind
} from './commands.ts';
import type { Improvement } from './improvement.ts';
import { buildSheet, type Sheet, type SheetWare } from './sheet.ts';

export type Wish = Character['wishlist'][number];
export type Order = Character['orders'][number];
type AddItem = Extract<Command, { type: 'addItem' }>;

/** What the shop sells for nuyen, and so what can be wished for. */
export const WISH_KINDS = [
	'weapon',
	'armor',
	'gear',
	'cyberware',
	'bioware',
	'vehicle',
	'accessory',
	'armorMod',
	'vehicleMod',
	'lifestyle'
] as const satisfies readonly ListKind[];
export type WishKind = (typeof WISH_KINDS)[number];

/** Each entry is priced on its own, so a list has to end somewhere. */
export const MAX_WISHES = 50;

export type WishCommand =
	/** Put an item on the wishlist, as the buy command takes it. Its parent may be another wish. */
	| { type: 'addWish'; item: AddItem; free?: boolean; markup?: number; planned?: boolean }
	/** Tick a wish or change what is wanted. Ticking one ticks what it is fitted to as well. */
	| {
			type: 'updateWish';
			id: string;
			planned?: boolean;
			rating?: number;
			qty?: number;
			grade?: string;
	  }
	/** Take a wish off the list, with what was to be fitted to it. */
	| { type: 'removeWish'; id: string }
	/** Buy wishes and take them off the list. In play each becomes an expense of its own. */
	| { type: 'buyWishes'; ids: string[] }
	/** In play: pay for an item now, and get it on the in-game day it arrives. */
	| { type: 'order'; item: AddItem; free?: boolean; markup?: number; arrives: string }
	/** The same for a wish, together with what is ticked to be fitted to it. */
	| { type: 'orderWish'; id: string; arrives: string }
	/** Change the day an order arrives. */
	| { type: 'updateOrder'; id: string; arrives: string }
	/** Put what was ordered on the character. */
	| { type: 'receiveOrder'; id: string }
	/** Take the money back and put what was ordered on the wishlist. */
	| { type: 'cancelOrder'; id: string };

const WISH_COMMANDS: readonly string[] = [
	'addWish',
	'updateWish',
	'removeWish',
	'buyWishes',
	'order',
	'orderWish',
	'updateOrder',
	'receiveOrder',
	'cancelOrder'
] satisfies WishCommand['type'][];
const isWishCommand = (cmd: AnyCommand): cmd is WishCommand => WISH_COMMANDS.includes(cmd.type);

/** The buy command for a wish. */
function wishBuy(w: Wish) {
	const item: AddItem = {
		type: 'addItem',
		kind: w.kind as WishKind,
		name: w.name,
		sourceId: w.sourceId,
		...(w.extra ? { extra: w.extra } : {}),
		...(w.rating === undefined ? {} : { rating: w.rating }),
		...(w.grade ? { grade: w.grade } : {}),
		...(w.qty === undefined ? {} : { qty: w.qty }),
		...(w.parentId ? { parentId: w.parentId } : {}),
		...(w.discounted ? { discounted: true } : {}),
		...(w.stolen ? { stolen: true } : {})
	};
	return { type: 'buy' as const, item, free: w.free, markup: w.markup };
}

/**
 * The context to buy a wish in. The item gets the wish's id, so that wishes to be fitted to it
 * still know their parent once it is bought.
 */
function wishContext(w: Wish, ctx: CareerContext): CareerContext {
	let first = true;
	return {
		...ctx,
		newId: () => {
			if (!first) return ctx.newId();
			first = false;
			return w.id;
		}
	};
}

function getItem(doc: Character, w: Wish, ctx: CareerContext) {
	for (const o of doc.orders) {
		const on = o.wishes.find((x) => x.id === w.parentId);
		if (on) throw new CommandError(`${on.name} is still on its way.`);
	}
	return purchase(doc, wishBuy(w), wishContext(w, ctx));
}

/** The wishes a wish is to be fitted to, outermost first. */
function parentWishes(doc: Character, w: Wish): Wish[] {
	const parent = w.parentId && doc.wishlist.find((x) => x.id === w.parentId);
	return parent ? [...parentWishes(doc, parent), parent] : [];
}

/** A wish and everything to be fitted to it. A wish always comes after its parent. */
function withFitted(doc: Character, id: string): Set<string> {
	const ids = new Set([id]);
	for (const w of doc.wishlist) if (w.parentId && ids.has(w.parentId)) ids.add(w.id);
	return ids;
}

function findWish(doc: Character, id: string): Wish {
	const w = doc.wishlist.find((x) => x.id === id);
	if (!w) throw new CommandError('That is not on the wishlist.');
	return w;
}

/** The character as if it had the wish with this id, to see what fits it. Others are unchanged. */
export function withWish(doc: Character, id: string | undefined, ctx: CareerContext): Character {
	const w = doc.wishlist.find((x) => x.id === id);
	if (!w) return doc;
	return [...parentWishes(doc, w), w].reduce((d, x) => getItem(d, x, ctx).next, doc);
}

const isWare = (kind: string) => kind === 'cyberware' || kind === 'bioware';

/** A wish the document can hold. Buying looks only at what its kind of item uses. */
function checked(w: Wish): Wish {
	const read = wishSchema.safeParse(w);
	if (!read.success || (w.parentId?.length ?? 0) > 100)
		throw new CommandError(`${w.name} cannot be wished for like that.`);
	return read.data;
}

function findOrder(doc: Character, id: string): Order {
	const order = doc.orders.find((o) => o.id === id);
	if (!order) throw new CommandError('That is not on order.');
	return order;
}

/** Pay for a wish and what is ticked to be fitted to it, and take them off the wishlist. */
function placeOrder(doc: Character, id: string, arrives: string, ctx: CareerContext): Character {
	if (!doc.created) throw new CommandError('Things can be ordered once the character is in play.');
	const root = findWish(doc, id);
	if (root.kind === 'lifestyle') throw new CommandError('A lifestyle is not delivered.');
	const day = arrivalDay(arrives);
	const parent = parentWishes(doc, root).at(-1);
	if (parent) throw new CommandError(`Buy or order ${parent.name} first.`);
	const fitted = withFitted(doc, id);
	const wishes = doc.wishlist.filter((w) => w === root || (w.planned && fitted.has(w.id)));
	let cost = 0;
	let tried = doc;
	for (const w of wishes) {
		const got = getItem(tried, w, ctx);
		tried = got.next;
		cost += got.cost;
	}
	doc.wishlist = doc.wishlist.filter((w) => !wishes.includes(w));
	doc.orders.push({ id, name: root.name, wishes, arrives: day });
	if (!wishes.every((w) => w.free))
		spend(doc, ctx, {
			type: 'Nuyen',
			cost: Math.round(cost * 100) / 100,
			reason: `Ordered ${wishes.map((w) => w.name).join(', ')}`.slice(0, 500),
			undo: { kind: NUYEN_UNDO[root.kind]!, objectId: id }
		});
	return doc;
}

function applyWishCommand(input: Character, cmd: WishCommand, ctx: CareerContext): Character {
	const doc = structuredClone(input);
	switch (cmd.type) {
		case 'addWish': {
			const { item } = cmd;
			if (!(WISH_KINDS as readonly unknown[]).includes(item?.kind))
				throw new CommandError('That cannot be bought with nuyen.');
			// Orders can come back to it.
			if (doc.wishlist.length + doc.orders.flatMap((o) => o.wishes).length >= MAX_WISHES)
				throw new CommandError(
					`A wishlist holds up to ${MAX_WISHES} things, with what is on order.`
				);
			const rec = purchaseRecord(item, ctx.rules);
			const w = checked({
				id: ctx.newId(),
				kind: item.kind,
				name: rec.name,
				sourceId: rec.id.toLowerCase(),
				planned: cmd.planned !== false,
				...(item.extra ? { extra: String(item.extra).slice(0, 200) } : {}),
				...(item.rating === undefined ? {} : { rating: item.rating }),
				...(item.grade && isWare(item.kind) ? { grade: item.grade } : {}),
				...(item.qty !== undefined && item.kind === 'gear' ? { qty: item.qty } : {}),
				...(item.parentId ? { parentId: item.parentId } : {}),
				...(item.discounted ? { discounted: true } : {}),
				...(item.stolen ? { stolen: true } : {}),
				...(cmd.free ? { free: true } : {}),
				...(cmd.markup ? { markup: cmd.markup } : {})
			});
			doc.wishlist.push(w);
			// Trying it out refuses what could not be bought.
			withWish(doc, w.id, ctx);
			if (w.planned) for (const p of parentWishes(doc, w)) p.planned = true;
			return doc;
		}
		case 'updateWish': {
			const w = findWish(doc, cmd.id);
			if (cmd.planned !== undefined) {
				w.planned = !!cmd.planned;
				if (w.planned) for (const p of parentWishes(doc, w)) p.planned = true;
				else {
					const fitted = withFitted(doc, w.id);
					for (const x of doc.wishlist) if (fitted.has(x.id)) x.planned = false;
				}
			}
			const { rating, qty, grade } = cmd;
			if (rating === undefined && qty === undefined && grade === undefined) return doc;
			if (rating !== undefined) w.rating = rating;
			if (qty !== undefined && w.kind === 'gear') w.qty = qty;
			if (grade !== undefined && isWare(w.kind)) w.grade = grade;
			checked(w);
			withWish(doc, w.id, ctx);
			return doc;
		}
		case 'removeWish': {
			const gone = withFitted(doc, findWish(doc, cmd.id).id);
			doc.wishlist = doc.wishlist.filter((w) => !gone.has(w.id));
			return doc;
		}
		case 'buyWishes': {
			const ids = new Set(Array.isArray(cmd.ids) ? cmd.ids : []);
			if (!ids.size) throw new CommandError('Tick what to buy first.');
			for (const id of ids) findWish(doc, id);
			let next = doc;
			for (const w of input.wishlist) {
				if (!ids.has(w.id)) continue;
				const parent = doc.wishlist.find((x) => x.id === w.parentId);
				if (parent && !ids.has(parent.id))
					throw new CommandError(`Buy ${parent.name} first, or together with ${w.name}.`);
				const buy = wishBuy(w);
				const own = wishContext(w, ctx);
				// Creation has no log to pay from: items count against the build's nuyen.
				next = next.created
					? applyCareerCommand(next, buy, own)
					: applyCommand(next, buy.item, own);
			}
			next.wishlist = next.wishlist.filter((w) => !ids.has(w.id));
			return next;
		}
		case 'order': {
			const { item, free, markup, arrives } = cmd;
			const wished = applyWishCommand(doc, { type: 'addWish', item, free, markup }, ctx);
			return placeOrder(wished, wished.wishlist.at(-1)!.id, arrives, ctx);
		}
		case 'orderWish':
			return placeOrder(doc, cmd.id, cmd.arrives, ctx);
		case 'updateOrder':
			findOrder(doc, cmd.id).arrives = arrivalDay(cmd.arrives);
			return doc;
		case 'receiveOrder': {
			const order = findOrder(doc, cmd.id);
			const rest = { ...doc, orders: doc.orders.filter((o) => o !== order) };
			return order.wishes.reduce((d, w) => getItem(d, w, ctx).next, rest);
		}
		case 'cancelOrder': {
			const { id } = findOrder(doc, cmd.id);
			dropOrder(doc, id);
			const paid = doc.expenses.findIndex((e) => e.type === 'Nuyen' && e.undo?.objectId === id);
			if (paid >= 0) doc.expenses.splice(paid, 1);
			return doc;
		}
	}
}

/** The rules record of an item to be bought. */
function purchaseRecord(item: AddItem, rules: RulesIndex) {
	const rec = rules.find(item.kind as WishKind, item.sourceId ?? '', item.name);
	if (!rec) throw new CommandError(`${item.name} is not in the ruleset.`);
	return rec;
}

/** Apply one command of any kind, in creation or in play. */
export function applyAnyCommand(doc: Character, cmd: AnyCommand, ctx: CareerContext): Character {
	if (isWishCommand(cmd)) return applyWishCommand(doc, cmd, ctx);
	return doc.created ? applyCareerCommand(doc, cmd, ctx) : applyCommand(doc, cmd as Command, ctx);
}

/** What a wish comes to, and what there is to choose about it. */
export interface WishQuote {
	id: string;
	/** Nuyen, or nothing when it cannot be bought. */
	cost?: number;
	/** The price without a markup, also for something free. Its delivery time depends on it. */
	list?: number;
	/** Essence the ware takes, at its grade. */
	essence?: number;
	/** How rare it is with its grade and what is ticked for it: "12R", or "+2" for a part that adds. */
	avail?: string;
	rating?: { min: number; max: number };
	/** Gear: how many come in a box. */
	box?: number;
	/** What it would be like with everything ticked for it, e.g. a drone's Body and armor. */
	stats?: string;
	/** Why it cannot be bought. */
	problem?: string;
}

/** A number of the sheet that the plan changes. */
export interface PlanChange {
	name: string;
	before: string;
	after: string;
}

export interface WishPlan {
	wishes: WishQuote[];
	/** Of everything ticked that can be bought. */
	cost: number;
	essence: { before: number; after: number };
	changes: PlanChange[];
	/** Things to know before buying, such as a drone with too many mods. */
	warnings: string[];
}

function wareOf(list: readonly SheetWare[], id: string): SheetWare | undefined {
	for (const w of list) {
		const hit = w.id === id ? w : wareOf(w.children, id);
		if (hit) return hit;
	}
	return undefined;
}

/** The numbers that ware, armor and gear change, by name. */
function sheetNumbers(sheet: Sheet): Map<string, string> {
	const d = sheet.derived;
	const init = (value: number, dice: number) => `${value} + ${dice}d6`;
	return new Map([
		...[...sheet.attributes, ...sheet.specialAttributes].map(
			(a) => [a.abbrev, String(a.totalValue)] as const
		),
		['Armor', String(d.armor)],
		['Dodge', String(d.dodge)],
		['Damage resistance', String(d.damageResistance)],
		['Initiative', init(d.initiativeValue, d.initiativeDice)],
		['Physical boxes', String(d.physicalCM)],
		['Stun boxes', String(d.stunCM)],
		['Physical limit', String(d.limitPhysical)],
		['Mental limit', String(d.limitMental)],
		['Social limit', String(d.limitSocial)]
	]);
}

/** The item as the sheet would show it, for wishes that have numbers of their own. */
function itemStats(w: Wish, doc: Character, sheet: Sheet, rules: RulesIndex): string | undefined {
	const parts: (string | false)[] = [];
	if (w.kind === 'weapon') {
		const x = sheet.weapons.find((i) => i.id === w.id);
		if (x) parts.push(`Pool ${x.pool}`, `DV ${x.damage}`, `AP ${x.ap}`, `Accuracy ${x.accuracy}`);
	} else if (w.kind === 'armor') {
		const x = sheet.armor.find((i) => i.id === w.id);
		if (x)
			parts.push(
				`Armor ${x.rating}`,
				x.capacityLeft !== undefined && `${x.capacityLeft} capacity left`
			);
	} else if (w.kind === 'vehicle') {
		const x = sheet.vehicles.find((i) => i.id === w.id);
		const v = doc.vehicles.find((i) => i.id === w.id);
		if (x && v) {
			const { slots, used } = vehicleSlots(v, rules);
			parts.push(
				`Handling ${x.handling}`,
				`Speed ${x.speed}`,
				`Accel ${x.accel}`,
				`Body ${x.body}`,
				`Armor ${x.armor}`,
				`Pilot ${x.pilot}`,
				`Sensor ${x.sensor}`,
				`${used} of ${slots} mod slots used`
			);
		}
	}
	return parts.filter(Boolean).join(' · ') || undefined;
}

/**
 * Price every wish, and try out the ticked ones together. Ticked ones are priced one after another,
 * as buying them does; the others on their own, with only what they are fitted to.
 */
export function planWishes(
	doc: Character,
	ctx: CareerContext,
	/** The improvements of a version of the character, when it was imported with some. */
	improvementsOf: (d: Character) => readonly Improvement[] = (d) =>
		collectImprovements(d, ctx.rules).improvements
): WishPlan {
	const { rules } = ctx;
	const sheetOf = (d: Character) => buildSheet(d, { rules, improvements: improvementsOf(d) });
	const quotes = new Map<string, WishQuote>();
	const failed = new Set<string>();
	/** Buy a wish on this version of the character; undefined, with the reason noted, if it can't be. */
	const attempt = (from: Character, w: Wish): Character | undefined => {
		try {
			if (w.parentId && failed.has(w.parentId))
				throw new CommandError('What it is fitted to cannot be bought.');
			const { next, cost, list } = getItem(from, w, ctx);
			quotes.set(w.id, { id: w.id, cost, list, ...purchaseChoices(from, wishBuy(w).item, ctx) });
			return next;
		} catch (e) {
			if (!(e instanceof CommandError)) throw e;
			failed.add(w.id);
			quotes.set(w.id, { id: w.id, problem: e.message });
			return undefined;
		}
	};
	let next = doc;
	let cost = 0;
	for (const w of doc.wishlist) {
		if (!w.planned) continue;
		next = attempt(next, w) ?? next;
		cost += quotes.get(w.id)!.cost ?? 0;
	}
	const before = sheetOf(doc);
	const after = next === doc ? before : sheetOf(next);
	const attributeTotal = (abbrev: string) =>
		[...after.attributes, ...after.specialAttributes].find((a) => a.abbrev === abbrev)
			?.totalValue ?? 0;
	const rarity = (w: Wish, d: Character) => {
		// Lifestyles have none.
		const avail = itemAvailability(d, w.id, {
			rules,
			improvements: improvementsOf(d),
			attributeTotal
		});
		if (avail) quotes.get(w.id)!.avail = avail;
	};
	const describe = (w: Wish, d: Character, sheet: Sheet) => {
		const quote = quotes.get(w.id)!;
		const essence = wareOf(sheet.cyberware, w.id)?.essence;
		if (essence) quote.essence = essence;
		const stats = itemStats(w, d, sheet, rules);
		if (stats) quote.stats = stats;
	};
	for (const w of doc.wishlist) {
		if (w.planned) {
			if (!failed.has(w.id)) {
				rarity(w, next);
				describe(w, next, after);
			}
			continue;
		}
		let base = doc;
		try {
			for (const p of parentWishes(doc, w)) base = getItem(base, p, ctx).next;
		} catch {
			// attempt() says that its parent cannot be bought.
		}
		const own = attempt(base, w);
		if (own) rarity(w, own);
		if (own && (isWare(w.kind) || ['weapon', 'armor', 'vehicle'].includes(w.kind)))
			describe(w, own, sheetOf(own));
	}
	const [a, b] = [sheetNumbers(before), sheetNumbers(after)];
	const changes = [...new Set([...a.keys(), ...b.keys()])].flatMap((name) => {
		const [was, now] = [a.get(name) ?? '0', b.get(name) ?? '0'];
		return was === now ? [] : [{ name, before: was, after: now }];
	});
	const full = overCapacity(doc, rules);
	const warnings = overCapacity(next, rules).flatMap((name) => {
		const known = full.indexOf(name);
		if (known >= 0) full.splice(known, 1);
		return known >= 0 ? [] : [`${name} would hold more than it has room for.`];
	});
	if (after.essence <= 0 && before.essence > 0)
		warnings.push('This would leave no Essence, which kills the character.');
	return {
		wishes: doc.wishlist.map((w) => quotes.get(w.id)!),
		cost: Math.round(cost * 100) / 100,
		essence: { before: before.essence, after: after.essence },
		changes,
		warnings
	};
}
