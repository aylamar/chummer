// SPDX-License-Identifier: GPL-3.0-or-later
// Attribute values. Port of Chummer/Backend/Attributes/Attribute.Core.cs (CharacterAttrib).
import { standardRound } from '@chummer/expr';
import { augmentedValueOf, valueOf, type Improvement, type ValueOfOptions } from './improvement.ts';

export interface AttributeInput {
	abbrev: string;
	/** Metatype limits from metatypes.xml (Chummer's RawMetatypeMinimum/Maximum/AugmentedMaximum). */
	metatypeMin: number;
	metatypeMax: number;
	metatypeAugMax: number;
	/** Points from priorities or sum-to-ten. */
	base: number;
	/** Points bought with karma. */
	karma: number;
	/** Shapeshifters ignore ReplaceAttribute improvements. */
	shapeshifter?: boolean;
}

export interface AttributeContext {
	improvements: readonly Improvement[];
	created?: boolean;
	critter?: boolean;
	ai?: boolean;
	metatypeCategory?: string;
	/** Character setting UnclampAttributeMinimum. */
	unclampAttributeMinimum?: boolean;
	/**
	 * For AGI and STR: replaced limbs and the sum of their attribute (each times its slot count).
	 * A function receives the attribute's maxima, which cap the limbs' values (see cyberlimbTotals).
	 */
	cyberlimbs?:
		| CyberlimbTotals
		| ((maxima: { totalMaximum: number; totalAugmentedMaximum: number }) => CyberlimbTotals);
	/** For EDG of an A.I.: the total of DEP. */
	depthTotal?: number;
}

export interface CyberlimbTotals {
	count: number;
	total: number;
	maxLimbs: number;
}

export interface AttributeValues {
	abbrev: string;
	metatypeMinimum: number;
	metatypeMaximum: number;
	metatypeAugmentedMaximum: number;
	/** Base plus free levels, at least the minimum. */
	totalBase: number;
	/** Natural value: base, free levels, minimum and karma, capped at the maximum. */
	value: number;
	/** Augmentations, clamped to the augmented maximum. */
	attributeModifiers: number;
	/** The value used in tests: natural value plus augmentations, averaged with cyberlimbs. */
	totalValue: number;
	totalMinimum: number;
	totalMaximum: number;
	totalAugmentedMaximum: number;
}

/** ReplaceAttribute improvements: the last enabled one with a non-zero field wins. */
function replaced(
	list: readonly Improvement[],
	abbrev: string,
	field: 'min' | 'max' | 'augmentedMax'
): number | undefined {
	for (let i = list.length - 1; i >= 0; i--) {
		const imp = list[i]!;
		if (
			imp.type === 'ReplaceAttribute' &&
			imp.improvedName === abbrev &&
			imp.enabled &&
			imp[field] !== 0
		)
			return imp[field];
	}
	return undefined;
}

/** Compute every value of one attribute. */
export function computeAttribute(a: AttributeInput, ctx: AttributeContext): AttributeValues {
	const list = ctx.improvements;
	const o: ValueOfOptions = { created: ctx.created };
	const abbrev = a.abbrev;
	const zombieMag =
		ctx.metatypeCategory === 'Cyberzombie' && (abbrev === 'MAG' || abbrev === 'MAGAdept');

	// Port of MetatypeMinimum, MetatypeMaximum, MetatypeAugmentedMaximum.
	const metatypeMinimum = a.shapeshifter
		? a.metatypeMin
		: (replaced(list, abbrev, 'min') ?? a.metatypeMin);
	let metatypeMaximum: number;
	if (abbrev === 'EDG' && ctx.ai && ctx.depthTotal !== undefined) metatypeMaximum = ctx.depthTotal;
	else if (a.shapeshifter) metatypeMaximum = a.metatypeMax;
	else {
		metatypeMaximum = replaced(list, abbrev, 'max') ?? a.metatypeMax;
		if (abbrev === 'ESS') metatypeMaximum += standardRound(valueOf(list, 'EssenceMax', o).value);
	}
	const metatypeAugmentedMaximum =
		abbrev === 'EDG' && ctx.ai
			? metatypeMaximum
			: a.shapeshifter
				? a.metatypeAugMax
				: (replaced(list, abbrev, 'augmentedMax') ?? a.metatypeAugMax);

	// Port of MinimumModifiers, MaximumModifiers, AugmentedMaximumModifiers: over the improvements
	// ValueOf would use for the attribute and its "Base" form.
	const usedFor = (name: string) => valueOf(list, 'Attribute', { ...o, improvedName: name }).used;
	const own = usedFor(abbrev);
	const base = usedFor(abbrev + 'Base');
	const sum = (xs: Improvement[], f: (i: Improvement) => number) =>
		xs.reduce((n, i) => n + f(i), 0);
	const minimumModifiers = sum(own, (i) => i.min * i.rating) + sum(base, (i) => i.min * i.rating);
	const maximumModifiers = sum(own, (i) => i.max * i.rating) + sum(base, (i) => i.max * i.rating);
	const augmentedMaximumModifiers = sum(own, (i) => i.augmentedMax * i.rating);
	const maxClamp =
		valueOf(list, 'AttributeMaxClamp', { ...o, improvedName: abbrev }).used.length > 0;

	// Port of TotalMaximum, RawMinimum, TotalMinimum, TotalAugmentedMaximum.
	const totalMaximum = zombieMag ? 1 : Math.max(0, metatypeMaximum + maximumModifiers);
	const rawMinimum = ctx.unclampAttributeMinimum
		? metatypeMinimum + minimumModifiers
		: Math.max(metatypeMinimum + minimumModifiers, 0);
	let totalMinimum = rawMinimum;
	if (zombieMag) totalMinimum = 1;
	else if (totalMinimum < 1)
		totalMinimum =
			ctx.critter || totalMaximum === 0 || ['EDG', 'MAG', 'MAGAdept', 'RES', 'DEP'].includes(abbrev)
				? 0
				: 1;
	const totalAugmentedMaximum = zombieMag
		? 1
		: maxClamp
			? totalMaximum
			: Math.max(0, metatypeAugmentedMaximum + maximumModifiers + augmentedMaximumModifiers);

	// Port of FreeBase, TotalBase, AttributeValueModifiers, Value.
	const freeBase = standardRound(
		Math.min(
			valueOf(list, 'Attributelevel', { ...o, improvedName: abbrev }).value,
			metatypeMaximum - metatypeMinimum
		)
	);
	const totalBase = Math.max(a.base + freeBase + rawMinimum, totalMinimum);
	const valueModifiers = standardRound(
		augmentedValueOf(list, 'Attribute', { ...o, improvedName: abbrev + 'Base' }).value
	);
	const value = Math.min(
		Math.max(a.base + freeBase + rawMinimum + valueModifiers, totalMinimum) + a.karma,
		totalMaximum
	);

	// Port of AttributeModifiers: augmentations are capped at the augmented maximum's headroom.
	const augmented = augmentedValueOf(list, 'Attribute', { ...o, improvedName: abbrev });
	let clamp = metatypeAugmentedMaximum - metatypeMaximum + augmentedMaximumModifiers;
	if (maxClamp) clamp = Math.min(clamp, totalMaximum - value);
	const attributeModifiers = Math.min(standardRound(augmented.value), clamp);

	// Port of CalculatedTotalValueCore.
	let totalValue: number;
	if (zombieMag) totalValue = 1;
	else {
		const meat = value + attributeModifiers;
		totalValue = meat;
		const limbs =
			typeof ctx.cyberlimbs === 'function'
				? ctx.cyberlimbs({ totalMaximum, totalAugmentedMaximum })
				: ctx.cyberlimbs;
		const usesLimbs = limbs && limbs.count > 0 && (abbrev === 'AGI' || abbrev === 'STR');
		if (usesLimbs) {
			const missing = Math.max(limbs.maxLimbs - limbs.count, 0);
			const limbTotal = limbs.total + Math.max(meat, 0) * missing;
			totalValue = Math.floor((limbTotal + limbs.maxLimbs - 1) / limbs.maxLimbs);
		}
		totalValue = Math.min(totalValue, totalAugmentedMaximum);
		if (totalValue < 1) {
			if (
				ctx.critter ||
				['EDG', 'RES', 'MAG', 'MAGAdept'].includes(abbrev) ||
				(abbrev === 'DEP' && ctx.metatypeCategory !== 'A.I.')
			)
				totalValue = 0;
			else if (
				augmented.value < 0 &&
				sum(
					augmented.used.filter((i) => i.custom),
					(i) => i.augmented * i.rating
				) < 0
			)
				totalValue = 0;
			else if (usesLimbs && limbs.total === 0) totalValue = 0;
			else if (
				(abbrev === 'REA' || abbrev === 'AGI') &&
				sum(
					augmented.used.filter((i) => i.source === 'ArmorEncumbrance'),
					(i) => i.augmented * i.rating
				) < 0
			)
				totalValue = 0;
			else totalValue = 1;
		}
	}

	return {
		abbrev,
		metatypeMinimum,
		metatypeMaximum,
		metatypeAugmentedMaximum,
		totalBase,
		value,
		attributeModifiers,
		totalValue,
		totalMinimum,
		totalMaximum,
		totalAugmentedMaximum
	};
}
