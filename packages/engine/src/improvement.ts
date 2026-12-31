// SPDX-License-Identifier: GPL-3.0-or-later
// Improvements: the effects items have on a character, and how they add up.
import type { ImprovementSource, ImprovementType } from './improvement-types.ts';

export type { ImprovementSource, ImprovementType } from './improvement-types.ts';

/**
 * One effect on a character. Port of the data fields of Chummer/Backend/Improvements/Improvement.cs
 * (see Improvement.Save for the field list).
 */
export interface Improvement {
	type: ImprovementType;
	source: ImprovementSource;
	/**
	 * Instance id of the item that created this improvement (Chummer's SourceName), with "Wireless"
	 * after it for its wireless bonus. See ownerOf.
	 */
	sourceName: string;
	/** What is improved: an attribute abbreviation, a skill name, and so on. */
	improvedName: string;
	/** Improvements with the same uniqueName and improvedName do not stack: the highest wins. */
	uniqueName?: string;
	target?: string;
	value: number;
	min: number;
	max: number;
	augmented: number;
	augmentedMax: number;
	rating: number;
	exclude?: string;
	/** Text condition, or "career"/"create" for improvements that only apply in one mode. */
	condition?: string;
	custom?: boolean;
	customName?: string;
	customId?: string;
	customGroup?: string;
	addToRating?: boolean;
	enabled: boolean;
	order?: number;
	notes?: string;
}

/**
 * The id of the item an improvement's source name stands for: port of the TrimEndOnce calls in
 * Armor.cs, and for an adept power that an item brings along (see adept-powers.ts), that item.
 */
export const ownerOf = (sourceName: string): string =>
	sourceName
		.replace(/-power-\d+$/, '')
		.replace(/Pair$/, '')
		.replace(/Wireless$/, '');

/** An improvement with Chummer's defaults filled in (Improvement constructor: rating 1, enabled). */
export function improvement(
	fields: Pick<Improvement, 'type' | 'source' | 'sourceName'> & Partial<Improvement>
): Improvement {
	return {
		improvedName: '',
		value: 0,
		min: 0,
		max: 0,
		augmented: 0,
		augmentedMax: 0,
		rating: 1,
		enabled: true,
		...fields
	};
}

export interface ValueOfOptions {
	/** Only improvements for this name (and, with includeNonImproved, ones with no name). */
	improvedName?: string;
	/** Only improvements that add to a skill's rating rather than to its pool. Default false. */
	addToRating?: boolean;
	/** Skip improvements with a condition other than the current mode's. Default true. */
	unconditionalOnly?: boolean;
	includeNonImproved?: boolean;
	/** Career mode (the character is created). Decides whether "career" or "create" conditions apply. */
	created?: boolean;
	/** Drop some improvements before stacking, e.g. matrix initiative gear for living personas. */
	exclude?: (i: Improvement) => boolean;
}

export interface ValueOfResult {
	value: number;
	used: Improvement[];
}

type Getter = (i: Improvement) => number;

/** The improvements of one type that apply, filtered the way MetaValueOfCoreAsync filters them. */
/** The enabled improvements of a type that apply, before any stacking. */
export function considered(
	list: readonly Improvement[],
	type: ImprovementType,
	o: ValueOfOptions
): Improvement[] {
	const unconditionalOnly = o.unconditionalOnly ?? true;
	const addToRating = o.addToRating ?? false;
	const accept = o.created ? 'career' : 'create';
	const acceptXPath = o.created ? '/character/created' : '/character/created = false';
	return list.filter((i) => {
		if (!i.enabled || i.type !== type) return false;
		if (unconditionalOnly && i.condition && i.condition !== accept && i.condition !== acceptXPath)
			return false;
		if (o.exclude?.(i)) return false;
		if ((i.addToRating ?? false) !== addToRating) return false;
		if (o.improvedName) {
			if (o.improvedName !== i.improvedName && !(o.includeNonImproved && !i.improvedName.trim()))
				return false;
		}
		return true;
	});
}

interface Totals {
	values: Map<string, number>;
	used: Map<string, Improvement[]>;
}

/** Sum one group (custom or not), applying uniquename stacking rules per improved name. */
function stack(list: Improvement[], get: Getter, precedence: boolean): Totals {
	const values = new Map<string, number>();
	const used = new Map<string, Improvement[]>();
	const uniqueNames = new Map<string, Set<string>>();
	const uniquePairs = new Map<string, [string, Improvement][]>();

	for (const i of list) {
		const name = i.improvedName;
		if (i.uniqueName) {
			if (!uniqueNames.has(name)) uniqueNames.set(name, new Set());
			uniqueNames.get(name)!.add(i.uniqueName);
			if (!uniquePairs.has(name)) uniquePairs.set(name, []);
			uniquePairs.get(name)!.push([i.uniqueName, i]);
			if (!values.has(name)) {
				values.set(name, 0);
				used.set(name, []);
			}
		} else {
			values.set(name, (values.get(name) ?? 0) + get(i));
			if (!used.has(name)) used.set(name, []);
			used.get(name)!.push(i);
		}
	}

	for (const [name, names] of uniqueNames) {
		const pairs = uniquePairs.get(name) ?? [];
		let total = values.get(name) ?? 0;
		const usedHere = used.get(name) ?? [];
		const highestOf = (unique: string): [number, Improvement | undefined] => {
			let best = -Infinity;
			let bestI: Improvement | undefined;
			for (const [u, i] of pairs)
				if (u === unique && get(i) > best) {
					best = get(i);
					bestI = i;
				}
			return [best, bestI];
		};
		if (precedence && names.has('precedence0')) {
			// Only the highest precedence0 value, plus every precedence-1, and only if that beats
			// the sum of everything else.
			const inner: Improvement[] = [];
			const [top, bestI] = highestOf('precedence0');
			let best = top;
			if (bestI) inner.push(bestI);
			if (names.has('precedence-1'))
				for (const [u, i] of pairs)
					if (u === 'precedence-1') {
						best += get(i);
						inner.push(i);
					}
			if (total < best) {
				total = best;
				usedHere.splice(0, usedHere.length, ...inner);
			}
		} else if (precedence && names.has('precedence1')) {
			// Every precedence1 and precedence-1 value together, if that beats everything else.
			const inner: Improvement[] = [];
			let sum = 0;
			for (const [u, i] of pairs)
				if (u === 'precedence1' || u === 'precedence-1') {
					sum += get(i);
					inner.push(i);
				}
			if (total < sum) {
				total = sum;
				usedHere.splice(0, usedHere.length, ...inner);
			}
		} else {
			// The highest value of each unique name.
			for (const unique of names) {
				const [best, bestI] = highestOf(unique);
				if (bestI) {
					total += best;
					usedHere.push(bestI);
				}
			}
		}
		values.set(name, total);
		used.set(name, usedHere);
	}
	return { values, used };
}

function metaValueOf(
	list: readonly Improvement[],
	type: ImprovementType,
	get: Getter,
	o: ValueOfOptions
): ValueOfResult {
	const pool = considered(list, type, o);
	const normal = stack(
		pool.filter((i) => !i.custom),
		get,
		true
	);
	// CHUMMER: custom improvements stack among themselves without the precedence rules, then add on.
	const custom = stack(
		pool.filter((i) => i.custom),
		get,
		false
	);
	for (const [name, v] of custom.values) {
		normal.values.set(name, (normal.values.get(name) ?? 0) + v);
		normal.used.set(name, [...(normal.used.get(name) ?? []), ...(custom.used.get(name) ?? [])]);
	}
	let value = 0;
	const used: Improvement[] = [];
	for (const [name, v] of normal.values) {
		value += v;
		used.push(...(normal.used.get(name) ?? []));
	}
	return { value, used };
}

/**
 * Total value of the improvements of a type.
 * Port of Chummer/Backend/Static/Managers/ImprovementManager.cs: ValueOf and MetaValueOfCoreAsync.
 * CHUMMER: drug positive attribute modifiers and the living persona exception need character
 * context; callers pass `exclude` for the latter, and the former is applied by the attribute code.
 */
export const valueOf = (
	list: readonly Improvement[],
	type: ImprovementType,
	o: ValueOfOptions = {}
): ValueOfResult => metaValueOf(list, type, (i) => i.value, o);

/** Total of augmented x rating. Port of ImprovementManager.cs: AugmentedValueOf. */
export const augmentedValueOf = (
	list: readonly Improvement[],
	type: ImprovementType,
	o: ValueOfOptions = {}
): ValueOfResult => metaValueOf(list, type, (i) => i.augmented * i.rating, o);
