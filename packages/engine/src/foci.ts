// SPDX-License-Identifier: GPL-3.0-or-later
// Foci: which are in use, the dice they add, and the karma and limits of bonding them. Also the karma
// for binding spirits.
import { standardRound } from '@chummer/expr';
import { gear as gearSchema, type Character, type Gear } from './character.ts';
import type { PoolPart } from './formulas.ts';
import { ownerOf, type Improvement } from './improvement.ts';

/** Settings key of each focus type's karma multiplier (CharacterSettings.Karma...Focus). */
export const FOCUS_KARMA_KEYS: Record<string, string> = {
	'Qi Focus': 'karmaqifocus',
	'Sustaining Focus': 'karmasustainingfocus',
	'Counterspelling Focus': 'karmacounterspellingfocus',
	'Banishing Focus': 'karmabanishingfocus',
	'Binding Focus': 'karmabindingfocus',
	'Weapon Focus': 'karmaweaponfocus',
	'Spellcasting Focus': 'karmaspellcastingfocus',
	'Ritual Spellcasting Focus': 'karmaritualspellcastingfocus',
	'Spell Shaping Focus': 'karmaspellshapingfocus',
	'Summoning Focus': 'karmasummoningfocus',
	'Alchemical Focus': 'karmaalchemicalfocus',
	'Centering Focus': 'karmacenteringfocus',
	'Masking Focus': 'karmamaskingfocus',
	'Disenchanting Focus': 'karmadisenchantingfocus',
	'Power Focus': 'karmapowerfocus',
	'Flexible Signature Focus': 'karmaflexiblesignaturefocus'
};

/** Every gear item of the character, nested ones included. */
export function allGear(doc: Character): Gear[] {
	const out: Gear[] = [];
	const walk = (list: readonly Gear[]) => {
		for (const g of list) {
			out.push(g);
			walk(g.children);
		}
	};
	walk(doc.gear);
	for (const a of doc.armor) walk(a.gear);
	for (const w of doc.cyberware) walk(w.gear);
	return out;
}

const isFocus = (g: Gear) => !!g.category?.endsWith('Foci');

/** A focus in use: bonded, and equipped with everything it sits in. */
export interface ActiveFocus {
	/** The name without its category, such as "Counterspelling Focus". */
	kind: string;
	/** What it is attuned to: a spell category, or for a spirit focus the choice made for it. */
	category: string;
	force: number;
}

/** The foci in use. Each focus of a stack counts by itself. */
export function activeFoci(doc: Character): ActiveFocus[] {
	const inUse: Gear[] = [];
	const walk = (list: readonly Gear[]) => {
		for (const g of list) {
			if (!g.equipped) continue;
			inUse.push(g);
			walk(g.children);
		}
	};
	walk(doc.gear);
	for (const a of doc.armor) if (a.equipped) walk(a.gear);
	const ware = (list: Character['cyberware']) => {
		for (const w of list) {
			walk(w.gear);
			ware(w.children);
		}
	};
	ware(doc.cyberware);
	const stacks = doc.stackedFoci.filter((s) => s.bonded && inUse.some((g) => g.id === s.gearId));
	return [...inUse.filter((g) => isFocus(g) && g.bonded), ...stacks.flatMap((s) => s.gear)].map(
		(g) => {
			// "Counterspelling Focus, Combat, Individualized, Partial" or "Binding Focus (2050)".
			const [, kind, category] =
				/^(.*? Focus)(?:,? \(?(Combat|Detection|Health|Illusion|Manipulation)\b)?/.exec(g.name) ??
				[];
			return { kind: kind ?? g.name, category: category ?? g.extra?.trim() ?? '', force: g.rating };
		}
	);
}

/** The Force of all foci in use, a stack counting every focus in it. */
export const activeFocusForce = (doc: Character): number =>
	activeFoci(doc).reduce((n, f) => n + f.force, 0);

/** The highest Force of the foci in use of a kind, and of a category where one is given. */
export const bestFocus = (foci: readonly ActiveFocus[], kind: string, category?: string): number =>
	Math.max(
		0,
		...foci
			.filter((f) => f.kind === kind && (category === undefined || f.category === category))
			.map((f) => f.force)
	);

/** Whether an improvement is the dice of a focus. The adept power that a qi focus holds is not. */
export function focusTest(doc: Character): (i: Improvement) => boolean {
	const ids = new Set(
		[...allGear(doc).filter(isFocus), ...doc.stackedFoci, ...doc.stackedFoci.flatMap((s) => s.gear)]
			.filter((g) => !('name' in g) || !g.name.startsWith('Qi Focus'))
			.map((g) => g.id.toLowerCase())
	);
	return (i) => !/-power-\d+$/.test(i.sourceName) && ids.has(ownerOf(i.sourceName).toLowerCase());
}

/**
 * The dice of one more focus on a pool that already has `counted` dice from another. Only one focus
 * may add its Force to a test (SR5 p. 318), so the best one counts.
 */
export function oneFocus(label: string, force: number, counted: number): PoolPart[] {
	if (force <= counted) return [];
	return [
		{ label, value: force },
		...(counted ? [{ label: 'Only one focus counts', value: -counted }] : [])
	];
}

/** A focus that helps with some spells or spirits only, for the player to pick when it fits. */
export interface FocusOption {
	name: string;
	/** The dice it adds, less those of the focus it takes the place of. */
	dice: number;
	/** What it adds to the limit. */
	limit?: number;
}

/**
 * The foci of a kind that beat the `counted` dice of the focus already in the pool.
 * CHUMMER: a spirit focus is for a spell category, so it goes by the spirits that the tradition
 * gives that category. The book attunes it to a type of spirit (SR5 p. 320).
 */
export function focusOptions(
	foci: readonly ActiveFocus[],
	kind: string,
	counted: number,
	spiritsOf: (category: string) => readonly string[] = () => []
): FocusOption[] {
	// SR5 p. 320: a banishing focus adds to the limit, which other foci do not touch.
	const limit = kind === 'Banishing Focus';
	return [...new Set(foci.filter((f) => f.kind === kind).map((f) => f.category))].flatMap(
		(category) => {
			const force = bestFocus(foci, kind, category);
			const dice = limit ? 0 : force - counted;
			if (force <= 0 || (!limit && dice <= 0)) return [];
			const fits = spiritsOf(category).join(' or ') || category;
			const name = `${kind}${fits ? ` (${fits})` : ''}`;
			return [
				{
					name: !limit && counted ? `${name} instead of the other` : name,
					dice,
					...(limit ? { limit: force } : {})
				}
			];
		}
	);
}

/** How many foci are bonded and their total Force. A stack is bonded as one focus. */
export function bondedFoci(doc: Character): { count: number; force: number } {
	const gear = new Map(allGear(doc).map((g) => [g.id, g]));
	const forces = [
		...doc.foci.flatMap((f) => gear.get(f.gearId)?.rating ?? []),
		...doc.stackedFoci.filter((s) => s.bonded).map(stackedFocusForce)
	];
	return { count: forces.length, force: forces.reduce((n, f) => n + f, 0) };
}

/**
 * What is wrong with the bonded foci in play: no more foci than Magic, and a total Force of at most
 * five times Magic (SR5 p. 318).
 * CHUMMER: Gear.RefreshSingleFocusRating has only the limit on Force.
 */
export function bondingProblem(doc: Character, magic: number): string | undefined {
	const { count, force } = bondedFoci(doc);
	if (count > magic) return `You can bond at most ${magic} foci (Magic).`;
	if (force > magic * 5)
		return `The Force of your bonded foci would be ${force}, more than ${magic * 5} (Magic × 5).`;
	return undefined;
}

/**
 * Karma to bond a focus. Port of Chummer/Backend/Uniques/Focus.cs: BindingKarmaCost: the focus's
 * rating times its type's multiplier; individualized foci cost 1 or 2 less.
 * FocusBindingKarmaCost and FocusBindingKarmaMultiplier improvements for the focus name change it;
 * one with a target applies only to a focus whose extra the target contains.
 */
export function focusBindingKarma(
	gear: Gear,
	multipliers: Record<string, number>,
	improvements: readonly Improvement[] = []
): number {
	let name = gear.name;
	let extra = 0;
	if (name.endsWith(', Individualized, Complete')) {
		extra = -2;
		name = name.replace(', Individualized, Complete', '');
	} else if (name.endsWith(', Individualized, Partial')) {
		extra = -1;
		name = name.replace(', Individualized, Partial', '');
	}
	const paren = name.indexOf('(');
	if (paren > -1) name = name.slice(0, paren - 1);
	const comma = name.indexOf(',');
	if (comma > -1) name = name.slice(0, comma);
	let multiplier = multipliers[name] ?? 1;
	const focusExtra = gear.extra?.trim() ?? '';
	for (const i of improvements) {
		if (i.improvedName !== name || !i.enabled) continue;
		if (i.target && (!focusExtra || !i.target.includes(focusExtra))) continue;
		if (i.type === 'FocusBindingKarmaCost') extra += i.value;
		else if (i.type === 'FocusBindingKarmaMultiplier') multiplier += i.value;
	}
	return standardRound(gear.rating * multiplier + extra);
}

/**
 * Karma for bound spirits and registered sprites. Port of CharacterCreate.CalculateBP: services
 * owed times KarmaSpirit, and a fettered spirit also its Force times KarmaSpiritFettering.
 */
export function spiritKarma(
	doc: Character,
	k: { spirit: number; spiritFettering: number }
): { spirits: number; sprites: number } {
	let spirits = 0;
	let sprites = 0;
	for (const s of doc.spirits) {
		const services = s.services * k.spirit;
		if (s.kind === 'Sprite') sprites += services;
		else spirits += services + (s.fettered ? s.force * k.spiritFettering : 0);
	}
	return { spirits, sprites };
}

export class StackError extends Error {}

/**
 * Stack two or more unbonded foci into one. Port of CharacterCreate.cmdCreateStackedFocus_Click:
 * the foci leave the gear list for the stack, a "Stacked Focus" gear item stands in for them, and
 * their combined Force may not pass 6 unless AllowHigherStackedFoci is on.
 */
export function createStackedFocus(
	doc: Character,
	gearIds: readonly string[],
	opts: { allowHigher: boolean; newId: () => string }
): void {
	const ids = [...new Set(gearIds)];
	const picked = ids.map((id) => doc.gear.find((g) => g.id === id));
	if (picked.some((g) => !g || (g.category !== 'Foci' && g.category !== 'Metamagic Foci')))
		throw new StackError('Only foci in the gear list can be stacked.');
	const foci = picked as Gear[];
	if (foci.some((g) => g.bonded)) throw new StackError('Bonded foci cannot be stacked.');
	if (foci.length < 2) throw new StackError('A stacked focus needs at least two foci.');
	const force = foci.reduce((n, g) => n + g.rating, 0);
	if (!opts.allowHigher && force > 6)
		throw new StackError(`The foci's combined Force (${force}) may not pass 6.`);
	const stackGear = gearSchema.parse({
		id: opts.newId(),
		sourceId: '',
		name: `Stacked Focus: ${foci.map((g) => (g.extra ? `${g.name} (${g.extra})` : g.name)).join(', ')}`,
		category: 'Stacked Focus',
		source: 'SR5',
		page: '1'
	});
	doc.gear = doc.gear.filter((g) => !ids.includes(g.id));
	doc.gear.push(stackGear);
	doc.stackedFoci.push({
		id: opts.newId(),
		gearId: stackGear.id,
		bonded: false,
		gearIds: foci.map((g) => g.id),
		gear: foci.map((g) => ({ ...g, bonded: true }))
	});
}

/** Port of StackedFocus.TotalForce. */
export const stackedFocusForce = (s: Character['stackedFoci'][number]) =>
	s.gear.reduce((n, g) => n + g.rating, 0);

/**
 * Karma to bond a stacked focus. Port of StackedFocus.BindingCost: each focus's Force times its
 * type's multiplier, with the focus binding improvements.
 */
export function stackedFocusBindingKarma(
	s: Character['stackedFoci'][number],
	multipliers: Record<string, number>,
	improvements: readonly Improvement[] = []
): number {
	return s.gear.reduce((n, g) => n + focusBindingKarma(g, multipliers, improvements), 0);
}

/**
 * The improvements for one weapon, with the weapon's id in place of its name. A weapon focus is one
 * weapon (SR5 p. 320), so a focus that only has a name counts for the first weapon of that name
 * that no other focus is for.
 */
export function bindToWeapons(
	improvements: readonly Improvement[],
	weapons: readonly { id: string; name: string }[]
): Improvement[] {
	const list = improvements.filter((i) => i.type === 'WeaponSpecificDice');
	const taken = new Set(list.map((i) => i.improvedName));
	return list.map((i) => {
		const named = weapons.filter((w) => w.name === i.improvedName);
		const weapon = named.find((w) => !taken.has(w.id)) ?? named[0];
		if (!weapon) return i;
		taken.add(weapon.id);
		return { ...i, improvedName: weapon.id };
	});
}
