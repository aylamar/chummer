// SPDX-License-Identifier: GPL-3.0-or-later
// Capacity checks at creation: armor capacity and vehicle mod slots.
// Port of the "Check item Capacities" part of CharacterCreate.ValidateCharacter, which runs when
// the setting EnforceCapacity is on (it is in every stock setting).
import { childNode, numberOf, textOf, type RulesIndex } from '@chummer/data';
import { valueToDec, valueToInt } from './bonus.ts';
import type { Character } from './character.ts';

/** A capacity string's number: "[2]" costs 2; of "x/[y]" only "[y]" counts. */
export function capacityValue(expr: string | undefined, rating: number): number {
	let s = (expr ?? '').trim();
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
	let capacity = capacityValue(textOf(node, 'armorcapacity'), armor.rating);
	const mods = armor.mods
		.filter((m) => !m.includedInParent)
		.map((m) => {
			const raw = textOf(rules.find('armorMod', m.sourceId, m.name)?.node, 'armorcapacity') ?? '';
			return {
				negative: raw.startsWith('-') || raw.startsWith('[-'),
				cost: capacityValue(raw, m.rating)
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

/** Names of the armor and vehicles that are over capacity. */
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
	return out;
}
