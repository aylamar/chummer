// SPDX-License-Identifier: GPL-3.0-or-later
// Which equipment gives its bonus now: what is equipped and, for a focus, bonded.
import type { Character, Gear } from './character.ts';

export interface ItemState {
	/** Whether it gives its bonus: equipped with everything it sits in and, for a focus, bonded. */
	active: boolean;
	/** What its improvements may name as their source, as `<source>|<lower-cased id>`. */
	keys: string[];
	focus?: true;
}

type Equipment = Pick<Character, 'gear' | 'armor' | 'weapons' | 'cyberware' | 'stackedFoci'>;

/**
 * The state of all gear, armor, armor mods, weapon accessories and foci. Port of Gear.cs:
 * ChangeEquippedStatus, and of Equipped and RefreshWirelessBonuses in Armor.cs, ArmorMod.cs,
 * Weapon.cs and WeaponAccessory.cs, which turn an item's improvements on and off with it and what
 * it sits in. Those of a wireless bonus name `<id>Wireless`.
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
		focus = false
	) => {
		out.push({
			active,
			keys: sources.map((s) => key(s, it.id)),
			...(focus ? { focus: true as const } : {})
		});
		out.push({
			active: active && it.wirelessOn,
			keys: sources.map((s) => key(s, `${it.id}Wireless`))
		});
	};
	const walk = (list: readonly Gear[] = [], parentOn = true) => {
		for (const g of list) {
			const on = parentOn && g.equipped;
			const focus = !!g.category?.endsWith('Foci');
			add(['Gear'], g, on && (!focus || g.bonded), focus);
			walk(g.children, on);
		}
	};
	const ware = (list: Character['cyberware'] = []) => {
		for (const w of list) {
			walk(w.gear);
			ware(w.children);
		}
	};
	const weapons = (list: Character['weapons'] = [], parentOn = true) => {
		for (const w of list) {
			const on = parentOn && w.equipped;
			for (const a of w.accessories ?? []) {
				// The accessory's own bonus doesn't need the weapon equipped; what it holds does.
				add(['WeaponAccessory'], a, a.equipped);
				walk(a.gear, on && a.equipped);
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
			add(['ArmorMod', 'Armor'], m, on);
			walk(m.gear, on);
		}
		walk(a.gear, a.equipped);
	}
	weapons(doc.weapons);
	ware(doc.cyberware);
	for (const s of doc.stackedFoci ?? []) {
		const item = doc.gear?.find((g) => g.id === s.gearId);
		out.push({
			active: s.bonded && !!item?.equipped,
			keys: [s.id, ...s.gear.map((g) => g.id)].map((id) => key('StackedFocus', id)),
			focus: true
		});
		// What a focus gave on its own ends when it goes into a stack.
		for (const g of s.gear) out.push({ active: false, keys: [key('Gear', g.id)] });
	}
	return out;
}
