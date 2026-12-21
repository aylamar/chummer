// SPDX-License-Identifier: GPL-3.0-or-later
// Redliner and Cyber-Singularity Seeker: bonuses that grow with the cyberlimbs a character has.
import { considered, improvement, type Improvement } from './improvement.ts';

export interface CountedLimb {
	/** limbslot from the data; empty for ware that is not a limb. */
	limbSlot: string;
	limbSlotCount: number;
	children: CountedLimb[];
}

/** The RedlinerExcludes setting of the stock settings. */
export const REDLINER_EXCLUDES = ['skull', 'torso'];

/** Port of Chummer/Backend/Equipment/Cyberware.cs: GetCyberlimbCount. */
export function cyberlimbCount(w: CountedLimb, exclude: readonly string[] = []): number {
	if (w.limbSlot && !exclude.includes(w.limbSlot)) return w.limbSlotCount;
	return w.children.reduce((n, c) => n + cyberlimbCount(c, exclude), 0);
}

export interface Redliner {
	/** One for each pair of cyberlimbs, at most 2. */
	count: number;
	/** RedlinerBonus: the count when a Seeker improvement names STR or AGI, else 0. */
	bonus: number;
	/** The Attribute (and PhysicalCM for BOX) improvements each Seeker improvement makes. */
	improvements: Improvement[];
}

/**
 * Port of Chummer/Backend/Characters/Character.cs: RefreshRedlinerImprovements and RedlinerBonus.
 * Each Seeker improvement naming an attribute gives that attribute the count as a value and
 * augmented bonus; one naming BOX takes three physical boxes per count away.
 */
export function redliner(
	improvements: readonly Improvement[],
	limbs: readonly CountedLimb[],
	o: { created?: boolean; exclude?: readonly string[] } = {}
): Redliner {
	const seekers = considered(improvements, 'Seeker', { created: o.created })
		.map((i) => i.improvedName)
		.filter((n) => n === 'BOX' || /^[A-Z]{3}$/.test(n));
	const total = limbs.reduce((n, w) => n + cyberlimbCount(w, o.exclude ?? REDLINER_EXCLUDES), 0);
	const count = Math.min(Math.trunc(total / 2), 2);
	const made = seekers.map((name) =>
		name === 'BOX'
			? improvement({
					type: 'PhysicalCM',
					source: 'Quality',
					sourceName: 'SEEKER_BOX',
					improvedName: 'BOX',
					value: count * -3
				})
			: improvement({
					type: 'Attribute',
					source: 'Quality',
					sourceName: `SEEKER_${name}`,
					improvedName: name,
					value: count,
					augmented: count
				})
	);
	return {
		count,
		bonus: seekers.some((n) => n === 'STR' || n === 'AGI') ? count : 0,
		improvements: made
	};
}
