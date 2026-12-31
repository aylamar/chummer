// SPDX-License-Identifier: GPL-3.0-or-later
// Bonding foci and binding spirits at creation: their karma.
import { standardRound } from '@chummer/expr';
import { gear as gearSchema, type Character, type Gear } from './character.ts';
import type { Improvement } from './improvement.ts';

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

/** The Force of all foci in use: bonded and equipped, a stack counting every focus in it. */
export function activeFocusForce(doc: Character): number {
	const inUse = new Set(allGear(doc).flatMap((g) => (g.equipped ? [g.id] : [])));
	const force = (list: readonly Gear[]) => list.reduce((n, g) => n + g.rating, 0);
	return (
		force(allGear(doc).filter((g) => g.category?.endsWith('Foci') && g.bonded && g.equipped)) +
		doc.stackedFoci
			.filter((s) => s.bonded && inUse.has(s.gearId))
			.reduce((n, s) => n + force(s.gear), 0)
	);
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
