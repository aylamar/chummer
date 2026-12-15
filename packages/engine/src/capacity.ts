// SPDX-License-Identifier: GPL-3.0-or-later
// Capacity checks at creation: armor capacity and vehicle mod slots.
// Port of the "Check item Capacities" part of CharacterCreate.ValidateCharacter, which runs when
// the setting EnforceCapacity is on (it is in every stock setting).
import { childNode, numberOf, textOf, type RulesIndex } from '@chummer/data';
import { valueToDec, valueToInt } from './bonus.ts';
import type { Character, Cyberware, Gear } from './character.ts';

/** A capacity string's number: "[2]" costs 2; of "x/[y]" only "[y]" counts. */
export function capacityValue(
	expr: string | undefined,
	rating: number,
	parentCapacity?: number
): number {
	let s = (expr ?? '').trim();
	// Mods such as YNT Softweave give a share of the armor's own capacity.
	if (parentCapacity !== undefined) s = s.replace(/\bCapacity\b/g, String(parentCapacity));
	const multi = s.indexOf('/[');
	if (multi > -1) s = s.slice(multi + 1);
	if (s.startsWith('[') && s.endsWith(']')) s = s.slice(1, -1);
	return valueToDec(s, rating);
}

/**
 * Port of Armor.CapacityRemaining for the Armor Suit Capacity rule: the armor's capacity, plus what
 * mods with a negative capacity give, less the capacity of the other mods and of its gear.
 * Undefined when the armor has no capacity (Chummer then skips the check).
 */
export function armorCapacityRemaining(
	armor: Character['armor'][number],
	rules: RulesIndex
): number | undefined {
	const node = rules.find('armor', armor.sourceId, armor.name)?.node;
	const base = capacityValue(textOf(node, 'armorcapacity'), armor.rating);
	let capacity = base;
	const mods = armor.mods
		.filter((m) => !m.includedInParent)
		.map((m) => {
			const raw = textOf(rules.find('armorMod', m.sourceId, m.name)?.node, 'armorcapacity') ?? '';
			return {
				negative: raw.startsWith('-') || raw.startsWith('[-'),
				cost: capacityValue(raw, m.rating, base)
			};
		});
	for (const m of mods) if (m.negative) capacity -= m.cost;
	if (!capacity) return undefined;
	for (const m of mods) capacity -= Math.max(m.cost, 0);
	for (const g of armor.gear) {
		if (g.includedInParent) continue;
		const gnode = rules.find('gear', g.sourceId, g.name)?.node;
		capacity -= capacityValue(textOf(gnode, 'armorcapacity'), g.rating) * g.qty;
	}
	return capacity;
}

/**
 * Port of Vehicle.Slots and SlotsUsed: max(Body, 4) plus added slots, against the slots of the
 * equipped mods. Body includes the body bonus of the mods.
 */
export function vehicleSlots(
	vehicle: Character['vehicles'][number],
	rules: RulesIndex
): { slots: number; used: number } {
	const node = rules.find('vehicle', vehicle.sourceId, vehicle.name)?.node;
	const mods = vehicle.mods
		.filter((m) => !m.includedInParent && m.equipped)
		.map((m) => ({ m, node: rules.find('vehicleMod', m.sourceId, m.name)?.node }));
	let body = numberOf(node, 'body');
	for (const { m, node: mn } of mods)
		body += valueToInt(textOf(childNode(mn, 'bonus'), 'body'), m.rating);
	const slots = Math.max(body, 4) + numberOf(node, 'addslots');
	const used = mods.reduce(
		(n, { m, node: mn }) => n + valueToInt(textOf(mn, 'slots'), m.rating),
		0
	);
	return { slots, used };
}

/** One part of a capacity string, with Rating and FixedValues worked out; "*" counts as 0. */
function part(s: string, rating: number): number {
	const t = s.trim();
	return t === '*' || t === '' ? 0 : valueToDec(t, rating);
}

/**
 * The capacity an item has for others, from Gear.CapacityRemaining and Cyberware.CapacityRemaining:
 * the part before "/[" of "x/[y]", or the whole string when it has no brackets. A bracketed
 * capacity alone ("[2]") is only a cost, so the item holds nothing.
 */
export function ownCapacity(expr: string | undefined, rating: number): number | undefined {
	const s = (expr ?? '').trim();
	const multi = s.indexOf('/[');
	if (multi > -1) return part(s.slice(0, multi), rating);
	if (s.includes('[')) return undefined;
	return part(s, rating);
}

/** What an item costs to fit inside another (Gear.PluginCapacity): its bracketed part, else 0. */
export function pluginCapacity(expr: string | undefined, rating: number): number {
	const s = (expr ?? '').trim();
	const multi = s.indexOf('/[');
	const bracket = multi > -1 ? s.slice(multi + 1) : s;
	if (!bracket.startsWith('[')) return 0;
	return part(bracket.slice(1, bracket.lastIndexOf(']')), rating);
}

/** Port of Gear.CapacityRemaining. Undefined when the gear has no capacity of its own. */
export function gearCapacityRemaining(g: Gear, rules: RulesIndex): number | undefined {
	const cap = textOf(rules.find('gear', g.sourceId, g.name)?.node, 'capacity');
	const own = ownCapacity(cap, g.rating);
	if (own === undefined || (own === 0 && !g.children.length)) return undefined;
	let left = own;
	for (const c of g.children) {
		if (c.includedInParent) continue;
		const cc = textOf(rules.find('gear', c.sourceId, c.name)?.node, 'capacity');
		left -= pluginCapacity(cc, c.rating) * c.qty;
	}
	return left;
}

/**
 * Port of Cyberware.CapacityRemaining: its capacity less what its parts and gear take; parts that
 * plug into a modular mount of the item, and parts it comes with, take nothing.
 */
export function cyberwareCapacityRemaining(w: Cyberware, rules: RulesIndex): number | undefined {
	const kind = w.kind === 'Bioware' ? 'bioware' : 'cyberware';
	const node = rules.find(kind, w.sourceId, w.name)?.node;
	const own = ownCapacity(textOf(node, 'capacity'), w.rating);
	if (own === undefined || (own === 0 && !w.children.length && !w.gear.length)) return undefined;
	const mount = textOf(node, 'hasmodularmount');
	let left = own;
	for (const c of w.children) {
		if (c.includedInParent) continue;
		const cnode = rules.find(
			c.kind === 'Bioware' ? 'bioware' : 'cyberware',
			c.sourceId,
			c.name
		)?.node;
		const plugs = textOf(cnode, 'plugsintomodularmount');
		if (plugs && plugs === mount) continue;
		left -= pluginCapacity(textOf(cnode, 'capacity'), c.rating);
	}
	for (const g of w.gear) {
		if (g.includedInParent) continue;
		left -= pluginCapacity(
			textOf(rules.find('gear', g.sourceId, g.name)?.node, 'capacity'),
			g.rating
		);
	}
	return left;
}

/** Names of the armor, vehicles, gear and cyberware that are over capacity. */
export function overCapacity(doc: Character, rules: RulesIndex): string[] {
	const out: string[] = [];
	for (const a of doc.armor) {
		const left = armorCapacityRemaining(a, rules);
		if (left !== undefined && left < 0) out.push(a.name);
	}
	for (const v of doc.vehicles) {
		const { slots, used } = vehicleSlots(v, rules);
		if (used > slots) out.push(v.name);
	}
	const gear = (list: readonly Gear[]) => {
		for (const g of list) {
			const left = gearCapacityRemaining(g, rules);
			if (left !== undefined && left < 0) out.push(g.name);
			gear(g.children);
		}
	};
	gear(doc.gear);
	for (const a of doc.armor) {
		gear(a.gear);
		for (const m of a.mods) gear(m.gear);
	}
	for (const w of doc.weapons) for (const a of w.accessories) gear(a.gear);
	const ware = (list: readonly Cyberware[]) => {
		for (const w of list) {
			const left = cyberwareCapacityRemaining(w, rules);
			if (left !== undefined && left < 0) out.push(w.name);
			gear(w.gear);
			ware(w.children);
		}
	};
	ware(doc.cyberware);
	return out;
}
