// SPDX-License-Identifier: GPL-3.0-or-later
// Loading, firing and unloading a weapon's clips.
import { numberOf, textOf, type RulesIndex } from '@chummer/data';
import type { Character, Gear, Weapon } from './character.ts';
import { weaponAmmo } from './weapons.ts';

export class AmmoError extends Error {}

export type AmmoCommand =
	/** Load a clip from a stock of ammunition (gearId), or refill it with the same rounds. */
	| { type: 'reloadWeapon'; id: string; gearId?: string; clip?: number }
	/** Put a clip's rounds back with the character's ammunition. */
	| { type: 'unloadWeapon'; id: string; clip?: number }
	/** Spend rounds from the active clip. */
	| { type: 'fireWeapon'; id: string; rounds: number }
	| { type: 'setActiveClip'; id: string; clip: number };

/** Every weapon the character has, with the gear list its ammunition comes from. */
export function allWeapons(doc: Character): { weapon: Weapon; stock: Gear[] }[] {
	const out: { weapon: Weapon; stock: Gear[] }[] = [];
	const add = (list: readonly Weapon[], stock: Gear[]) => {
		for (const w of list) {
			out.push({ weapon: w, stock });
			add(w.underbarrel, stock);
		}
	};
	add(doc.weapons, doc.gear);
	for (const v of doc.vehicles) {
		add(v.weapons, v.gear);
		for (const m of v.weaponMounts) add(m.weapons, v.gear);
		for (const m of v.mods) add(m.weapons, v.gear);
	}
	return out;
}

const weaponNode = (rules: RulesIndex, w: Weapon) => rules.find('weapon', w.sourceId, w.name)?.node;

/** Rounds one clip holds, as Weapon.cs: CalculatedAmmo shows it. */
export function clipCapacity(doc: Character, rules: RulesIndex, w: Weapon): number {
	const node = weaponNode(rules, w);
	const ammo = weaponAmmo({
		name: w.name,
		category: w.category ?? textOf(node, 'category') ?? '',
		skill: '',
		rating: 0,
		wirelessOn: w.wirelessOn,
		node,
		accessories: w.accessories.map((a) => ({
			name: a.name,
			rating: a.rating,
			equipped: a.equipped,
			wirelessOn: a.wirelessOn,
			node: rules.find('accessory', a.sourceId, a.name)?.node
		})),
		attr: () => 0,
		physicalLimit: 0,
		improvements: [],
		created: doc.created,
		settings: {
			moreLethalGameplay: false,
			unarmedImprovementsApplyToWeapons: false,
			restrictRecoil: true
		},
		ranges: []
	});
	const m = /^(?:\d+[x×*])?(\d+)/.exec(ammo);
	return m ? Number(m[1]) : 0;
}

/** Port of Weapon.cs: AmmoSlots and GetClipProvidingAccessories (its own clips, and spare ones). */
function clipCount(rules: RulesIndex, w: Weapon): number {
	const spare = w.accessories.map((a) =>
		numberOf(rules.find('accessory', a.sourceId, a.name)?.node, 'ammoslots')
	);
	return spare.reduce((n, x) => n + x, Math.max(1, numberOf(weaponNode(rules, w), 'ammoslots', 1)));
}

/**
 * The weapon's clips, with empty ones for those never loaded. A clip whose accessory is gone goes too,
 * once it is empty.
 */
export function weaponClips(rules: RulesIndex, w: Weapon): Weapon['clips'] {
	const clips = [...w.clips];
	const count = Math.max(clipCount(rules, w), w.activeClip + 1);
	while (clips.length < count) clips.push({ rounds: 0 });
	while (clips.length > count && !clips.at(-1)!.rounds) clips.pop();
	return clips;
}

const sameAmmo = (a: Gear, b: Gear) =>
	(a.sourceId && b.sourceId ? a.sourceId === b.sourceId : a.name === b.name) &&
	a.rating === b.rating &&
	(a.extra ?? '') === (b.extra ?? '');

function findGear(list: Gear[], id: string): { list: Gear[]; gear: Gear } | undefined {
	for (const g of list) {
		if (g.id === id) return { list, gear: g };
		const inner = findGear(g.children, id);
		if (inner) return inner;
	}
	return undefined;
}

/** Put loaded rounds back: onto a matching stock, or as a stock of their own. */
function returnRounds(stock: Gear[], ammo: Gear, rounds: number) {
	if (rounds <= 0) return;
	const match = stock.find((g) => sameAmmo(g, ammo));
	if (match) match.qty += rounds;
	else stock.push({ ...structuredClone(ammo), qty: rounds });
}

/**
 * Port of Chummer/Backend/Equipment/Weapon.cs: Reload, and of the career screen's fire and unload
 * buttons. Loaded rounds move out of the stock into the clip, and back again when unloaded.
 */
export function applyAmmoCommand(
	doc: Character,
	cmd: AmmoCommand,
	ctx: { rules: RulesIndex; newId: () => string }
): void {
	const hit = allWeapons(doc).find((x) => x.weapon.id === cmd.id);
	if (!hit) throw new AmmoError('Unknown weapon.');
	const { weapon: w, stock } = hit;
	w.clips = weaponClips(ctx.rules, w);
	const index = (n: number | undefined) => {
		const i = n ?? w.activeClip;
		if (!Number.isInteger(i) || i < 0 || i >= w.clips.length)
			throw new AmmoError('That clip does not exist.');
		return i;
	};
	switch (cmd.type) {
		case 'setActiveClip':
			w.activeClip = index(cmd.clip);
			return;
		case 'fireWeapon': {
			const clip = w.clips[w.activeClip]!;
			if (!Number.isInteger(cmd.rounds) || cmd.rounds < 1 || cmd.rounds > 1000)
				throw new AmmoError('Fire at least one round.');
			if (clip.rounds < cmd.rounds)
				throw new AmmoError(
					clip.rounds ? `Only ${clip.rounds} rounds are left.` : 'The clip is empty; reload first.'
				);
			clip.rounds -= cmd.rounds;
			if (clip.ammo) clip.ammo.qty = clip.rounds;
			return;
		}
		case 'unloadWeapon': {
			const clip = w.clips[index(cmd.clip)]!;
			if (clip.ammo) returnRounds(stock, clip.ammo, clip.rounds);
			w.clips[index(cmd.clip)] = { rounds: 0 };
			return;
		}
		case 'reloadWeapon': {
			const i = index(cmd.clip);
			const clip = w.clips[i]!;
			const capacity = clipCapacity(doc, ctx.rules, w);
			const node = weaponNode(ctx.rules, w);
			const requireAmmo = textOf(node, 'requireammo') !== 'False';
			if (!requireAmmo) {
				// Weapons with their own power or arrows-on-the-string refill to full.
				w.clips[i] = { rounds: capacity };
				return;
			}
			let source: { list: Gear[]; gear: Gear } | undefined;
			if (cmd.gearId) {
				source = findGear(stock, cmd.gearId);
				if (!source) throw new AmmoError('That ammunition is not in the inventory.');
			} else if (clip.ammo) {
				const match = stock.find((g) => sameAmmo(g, clip.ammo!));
				if (match) source = { list: stock, gear: match };
			}
			if (!source) throw new AmmoError('Choose ammunition to load.');
			if (capacity <= 0) throw new AmmoError(`${w.name} does not take clips.`);
			// Rounds still in the clip go back first, so a reload tops the clip up.
			if (clip.ammo) returnRounds(stock, clip.ammo, clip.rounds);
			const take = Math.min(capacity, Math.floor(source.gear.qty));
			if (take <= 0) throw new AmmoError(`No ${source.gear.name} is left.`);
			source.gear.qty -= take;
			const loaded: Gear = { ...structuredClone(source.gear), id: ctx.newId(), qty: take };
			if (source.gear.qty <= 0) source.list.splice(source.list.indexOf(source.gear), 1);
			w.clips[i] = { ammo: loaded, rounds: take };
			return;
		}
	}
}
