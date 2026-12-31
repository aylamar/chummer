// SPDX-License-Identifier: GPL-3.0-or-later
// Comparing two sets of improvements, for the import report and for checking the engine against
// characters saved by Chummer.
import type { Improvement } from './improvement.ts';
import type { ImprovementType } from './improvement-types.ts';

/**
 * Types whose improved name is the instance id of a child object Chummer created (a limit
 * modifier, a quality, a contact...). Those ids cannot match, so the name is ignored.
 */
export const LINK_TYPES = new Set<ImprovementType>([
	'LimitModifier',
	'SpecificQuality',
	'Gear',
	'Weapon',
	'AddContact',
	'ContactForcedLoyalty',
	'ContactMakeFree',
	'ContactForceGroup',
	'MentorSpirit',
	'Paragon',
	'Spell',
	'AIProgram',
	'Echo',
	'MartialArt',
	'FreeWare'
]);

/** A stable text key for an improvement: everything that affects totals. */
export function improvementKey(i: Improvement): string {
	const name = LINK_TYPES.has(i.type) ? '' : i.improvedName;
	return [
		i.type,
		i.source,
		i.sourceName,
		name,
		LINK_TYPES.has(i.type) ? '' : (i.uniqueName ?? ''),
		i.value,
		i.min,
		i.max,
		i.augmented,
		i.augmentedMax,
		i.rating,
		i.addToRating ? 1 : 0,
		i.condition ?? '',
		i.target ?? '',
		i.exclude ?? ''
	].join('|');
}

export interface ImprovementDiff {
	matched: number;
	/** In the expected set only. */
	missing: Improvement[];
	/** In the actual set only. */
	extra: Improvement[];
}

/** Multiset difference of two improvement lists by improvementKey. */
export function diffImprovements(
	expected: readonly Improvement[],
	actual: readonly Improvement[]
): ImprovementDiff {
	const pool = new Map<string, Improvement[]>();
	for (const i of actual) {
		const k = improvementKey(i);
		if (!pool.has(k)) pool.set(k, []);
		pool.get(k)!.push(i);
	}
	let matched = 0;
	const missing: Improvement[] = [];
	for (const i of expected) {
		const hit = pool.get(improvementKey(i));
		if (hit?.length) {
			hit.pop();
			matched++;
		} else missing.push(i);
	}
	return { matched, missing, extra: [...pool.values()].flat() };
}
