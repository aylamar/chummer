// SPDX-License-Identifier: GPL-3.0-or-later
// Which equipment gives its bonus now: what is equipped and, for a focus, bonded.
import type { Character, Gear } from './character.ts';

export interface ItemState {
	/** Whether it gives its bonus: equipped with everything it sits in and, for a focus, bonded. */
	active: boolean;
	/** What its improvements may name as their source, as `<source>|<lower-cased id>`. */
	keys: string[];
	/**
	 * What turning it on can add: a focus has no improvements until it is bonded, and nothing has
	 * those of its wireless bonus until its wireless is on.
	 */
	kind?: 'focus' | 'wireless';
}

type Equipment = Pick<Character, 'gear' | 'armor' | 'weapons' | 'cyberware' | 'stackedFoci'>;

/**
 * The state of all gear, armor, armor mods, weapon accessories and foci. Port of Gear.cs:
 * ChangeEquippedStatus, and of Equipped and RefreshWirelessBonuses in Armor.cs, ArmorMod.cs,
 * Weapon.cs and WeaponAccessory.cs, which turn an item's improvements on and off with it and what
 * it sits in. Those of a wireless bonus name `<id>Wireless` and need the wireless of the item and
 * of what holds it.
 *
 * CHUMMER: Armor.Equipped looks for its mods' improvements under the armor's own id, so they stay
 * on when only the armor is unequipped. Here they go off, as collectImprovements has it. A stack's
 * improvements name the stack, or the focus in it once they are re-applied (ReaddImprovements).
 */
export function itemStates(doc: Partial<Equipment>): ItemState[] {
	const out: ItemState[] = [];
	const key = (source: string, id: string) => `${source}|${id.toLowerCase()}`;
	const add = (
		sources: string[],
		it: { id: string; wirelessOn: boolean },
		active: boolean,
		parentWireless = true,
		focus = false
	) => {
		out.push({
			active,
			keys: sources.map((s) => key(s, it.id)),
			...(focus ? { kind: 'focus' as const } : {})
		});
		wireless(sources, it, active && parentWireless);
	};
	const wireless = (sources: string[], it: { id: string; wirelessOn: boolean }, on: boolean) =>
		out.push({
			active: on && it.wirelessOn,
			keys: sources.map((s) => key(s, `${it.id}Wireless`)),
			kind: 'wireless'
		});
	const walk = (list: readonly Gear[] = [], parentOn = true, parentWireless = true) => {
		for (const g of list) {
			const on = parentOn && g.equipped;
			const focus = !!g.category?.endsWith('Foci');
			add(['Gear'], g, on && (!focus || g.bonded), parentWireless, focus);
			// The adept power that only a qi focus gives.
			if (focus && g.name.startsWith('Qi Focus'))
				out.push({
					active: on && g.bonded,
					keys: [key('Power', `${g.id}-power-0`)],
					kind: 'focus'
				});
			walk(g.children, on, g.wirelessOn);
		}
	};
	const ware = (list: Character['cyberware'] = [], parentWireless = true) => {
		for (const w of list) {
			// Ware is always in; only its wireless turns on and off.
			wireless([w.kind], w, parentWireless);
			out.push({
				active: parentWireless && w.wirelessOn,
				keys: [key(w.kind, `${w.id}WirelessPair`)]
			});
			walk(w.gear, true, w.wirelessOn);
			ware(w.children, w.wirelessOn);
		}
	};
	const weapons = (list: Character['weapons'] = [], parentOn = true) => {
		for (const w of list) {
			const on = parentOn && w.equipped;
			for (const a of w.accessories ?? []) {
				// The accessory's own bonus doesn't need the weapon equipped; what it holds does.
				add(['WeaponAccessory'], a, a.equipped, w.wirelessOn);
				walk(a.gear, on && a.equipped, a.wirelessOn);
			}
			weapons(w.underbarrel, on);
		}
	};
	walk(doc.gear);
	for (const a of doc.armor ?? []) {
		add(['Armor'], a, a.equipped);
		for (const m of a.mods ?? []) {
			const on = a.equipped && m.equipped;
			// CHUMMER: ArmorMod.RefreshWirelessBonuses gives the source as Armor.
			add(['ArmorMod', 'Armor'], m, on, a.wirelessOn);
			walk(m.gear, on, m.wirelessOn);
		}
		walk(a.gear, a.equipped, a.wirelessOn);
	}
	weapons(doc.weapons);
	ware(doc.cyberware);
	for (const s of doc.stackedFoci ?? []) {
		const item = doc.gear?.find((g) => g.id === s.gearId);
		out.push({
			active: s.bonded && !!item?.equipped,
			keys: [s.id, ...s.gear.map((g) => g.id)].map((id) => key('StackedFocus', id)),
			kind: 'focus'
		});
		// What a focus gave on its own ends when it goes into a stack.
		for (const g of s.gear) out.push({ active: false, keys: [key('Gear', g.id)] });
	}
	return out;
}
