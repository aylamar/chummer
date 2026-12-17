// SPDX-License-Identifier: GPL-3.0-or-later
// Karma and point costs of attributes, skills and skill groups, with the cost improvements that
// qualities give (Uncouth, Uneducated, College Education, Jack of All Trades, School of Hard
// Knocks and so on). Ports of the cost properties of Chummer/Backend/Attributes/Attribute.Core.cs,
// Skills/Skill.cs, Skills/KnowledgeSkill.cs and Skills/SkillGroup.cs.
// CHUMMER: the CompensateSkillGroupKarmaDifference and AlternateMetatypeAttributeKarma options
// (both off in every stock setting) are not modelled.
import { standardRound } from '@chummer/expr';
import type { KarmaCosts } from './build.ts';
import { valueOf, type Improvement, type ImprovementType } from './improvement.ts';

export interface CostOptions {
	/** Career mode: decides which "create"/"career" conditions apply. */
	created?: boolean;
}

/**
 * The improvements of a type for a name, plus those with no name.
 * Port of ImprovementManager.GetCachedImprovementListForValueOf(..., strImprovedName, true).
 */
function forName(
	list: readonly Improvement[],
	type: ImprovementType,
	name: string | undefined,
	o: CostOptions
): Improvement[] {
	if (name === undefined) return [];
	return valueOf(list, type, { created: o.created, improvedName: name, includeNonImproved: true })
		.used;
}

/** Apply a multiplier and an extra the way Chummer does: multiply first, then StandardRound. */
function finish(cost: number, multiplier: number, extra: number): number {
	return multiplier !== 1 ? standardRound(cost * multiplier + extra) : cost + standardRound(extra);
}

/** Improvements that add an amount for each level from the improvement's minimum up to its maximum. */
function perLevel(i: Improvement, lower: number, upper: number): number {
	return i.value * (Math.min(upper, i.max === 0 ? Infinity : i.max) - Math.max(lower, i.min - 1));
}

const inRange = (i: Improvement, n: number) => (i.max === 0 || n <= i.max) && i.min <= n;

export interface CostSkill {
	name: string;
	category?: string;
}

/**
 * Karma to raise an active skill from `lower` to `upper`. Port of Skill.cs: RangeCost: the first
 * level costs KarmaNewActiveSkill, each later one its level times KarmaImproveActiveSkill, changed
 * by ActiveSkillKarmaCost and SkillCategoryKarmaCost improvements (and their multipliers).
 */
export function activeSkillRangeCost(
	lower: number,
	upper: number,
	skill: CostSkill,
	k: Pick<KarmaCosts, 'newActiveSkill' | 'improveActiveSkill'>,
	improvements: readonly Improvement[],
	o: CostOptions = {}
): number {
	if (lower >= upper) return 0;
	const levels = (upper * (upper + 1) - lower * (lower + 1)) / 2;
	let cost =
		lower === 0
			? (levels - 1) * k.improveActiveSkill + k.newActiveSkill
			: levels * k.improveActiveSkill;
	let extra = 0;
	let multiplier = 1;
	for (const [type, name] of [
		['ActiveSkillKarmaCost', skill.name],
		['SkillCategoryKarmaCost', skill.category]
	] as const)
		for (const i of forName(improvements, type, name, o))
			if (i.min <= lower) extra += perLevel(i, lower, upper);
	for (const [type, name] of [
		['ActiveSkillKarmaCostMultiplier', skill.name],
		['SkillCategoryKarmaCostMultiplier', skill.category]
	] as const)
		for (const i of forName(improvements, type, name, o))
			if (i.min <= lower) multiplier *= i.value / 100;
	cost = finish(cost, multiplier, extra);
	return Math.max(cost, 0);
}

/**
 * Karma an active skill's levels cost at creation, without specializations. Port of Skill.cs:
 * CurrentKarmaCost: with a skill group raised with karma, the group's levels are paid by the group
 * and only the levels below and above them by the skill.
 */
export function activeSkillKarmaCost(
	skill: CostSkill & {
		/** Rating before karma: Base + FreeKarma + rating modifiers. */
		lower: number;
		totalBaseRating: number;
		/** The skill group's karma levels and the lowest TotalBaseRating of its skills. */
		group?: { karma: number; upper: number };
	},
	k: Pick<KarmaCosts, 'newActiveSkill' | 'improveActiveSkill'>,
	improvements: readonly Improvement[],
	o: CostOptions = {}
): number {
	if (skill.totalBaseRating === 0) return 0;
	const range = (a: number, b: number) => activeSkillRangeCost(a, b, skill, k, improvements, o);
	if (skill.group && skill.group.karma > 0) {
		const groupLower = skill.group.upper - skill.group.karma;
		return Math.max(
			0,
			range(skill.lower, groupLower) + range(skill.group.upper, skill.totalBaseRating)
		);
	}
	return Math.max(0, range(skill.lower, skill.totalBaseRating));
}

/**
 * Karma a knowledge skill's levels cost at creation, without specializations. Port of
 * KnowledgeSkill.cs: CurrentKarmaCost, with KnowledgeSkillKarmaCost, SkillCategoryKarmaCost and
 * KnowledgeSkillKarmaCostMinimum improvements.
 */
export function knowledgeSkillKarmaCost(
	skill: CostSkill & { lower: number; totalBaseRating: number },
	k: Pick<KarmaCosts, 'newKnowledgeSkill' | 'improveKnowledgeSkill'>,
	improvements: readonly Improvement[],
	o: CostOptions = {}
): number {
	const total = skill.totalBaseRating;
	const lower = skill.lower;
	let cost = ((total * (total + 1) - lower * (lower + 1)) / 2) * k.improveKnowledgeSkill;
	if (lower === 0 && cost > 0) cost += k.newKnowledgeSkill - k.improveKnowledgeSkill;
	let minOverride = Infinity;
	for (const name of [skill.name, skill.category])
		for (const i of forName(improvements, 'KnowledgeSkillKarmaCostMinimum', name, o))
			if (inRange(i, total)) minOverride = Math.min(minOverride, standardRound(i.value));
	let extra = 0;
	let multiplier = 1;
	for (const [type, name] of [
		['KnowledgeSkillKarmaCost', skill.name],
		['SkillCategoryKarmaCost', skill.category]
	] as const)
		for (const i of forName(improvements, type, name, o))
			if (i.min <= total) extra += perLevel(i, lower, total);
	for (const [type, name] of [
		['KnowledgeSkillKarmaCostMultiplier', skill.name],
		['SkillCategoryKarmaCostMultiplier', skill.category]
	] as const)
		for (const i of forName(improvements, type, name, o))
			if (i.min <= total) multiplier *= i.value / 100;
	cost = cost * multiplier + extra;
	if (minOverride !== Infinity)
		for (let level = 0; level < lower; level++) {
			const loop = level === 0 ? k.newKnowledgeSkill : level * k.improveKnowledgeSkill;
			const diff = minOverride - standardRound((loop + extra) * multiplier);
			if (diff > 0) cost += diff;
		}
	return Math.max(standardRound(cost), 0);
}

export interface CostGroup {
	name: string;
	/** Categories of the group's skills (SkillGroup.GetRelevantSkillCategories). */
	categories: readonly string[];
}

/** SkillGroupKarmaCost improvements for the group and SkillGroupCategoryKarmaCost for its skills' categories. */
function groupImprovements(
	group: CostGroup,
	improvements: readonly Improvement[],
	o: CostOptions,
	multiplier: boolean
): Improvement[] {
	const own = forName(
		improvements,
		multiplier ? 'SkillGroupKarmaCostMultiplier' : 'SkillGroupKarmaCost',
		group.name,
		o
	);
	const type: ImprovementType = multiplier
		? 'SkillGroupCategoryKarmaCostMultiplier'
		: 'SkillGroupCategoryKarmaCost';
	const byCategory = valueOf(improvements, type, { created: o.created }).used.filter((i) =>
		group.categories.includes(i.improvedName)
	);
	return [...own, ...byCategory];
}

/**
 * Karma a skill group's karma levels cost at creation. Port of SkillGroup.cs: CurrentKarmaCost:
 * the levels below the lowest of its skills' ratings, KarmaNewSkillGroup when that is a single
 * first level, else KarmaImproveSkillGroup per level.
 */
export function skillGroupKarmaCost(
	group: CostGroup & { karma: number; upper: number },
	k: Pick<KarmaCosts, 'newSkillGroup' | 'improveSkillGroup'>,
	improvements: readonly Improvement[],
	o: CostOptions = {}
): number {
	if (group.karma === 0) return 0;
	const upper = group.upper;
	const lower = upper - group.karma;
	let cost = (upper * (upper + 1) - lower * (lower + 1)) / 2;
	cost *= cost === 1 ? k.newSkillGroup : k.improveSkillGroup;
	let extra = 0;
	let multiplier = 1;
	for (const i of groupImprovements(group, improvements, o, false))
		if (i.min <= lower) extra += perLevel(i, lower, upper);
	for (const i of groupImprovements(group, improvements, o, true))
		if (i.min <= lower) multiplier *= i.value / 100;
	return Math.max(finish(cost, multiplier, extra), 0);
}

/**
 * Karma an attribute's karma levels cost at creation. Port of Attribute.Core.cs: TotalKarmaCost:
 * each level its value times KarmaAttribute, changed by AttributeKarmaCost improvements.
 */
export function attributeKarmaCost(
	abbrev: string,
	totalBase: number,
	karma: number,
	k: Pick<KarmaCosts, 'attribute'>,
	improvements: readonly Improvement[],
	o: CostOptions = {}
): number {
	if (karma === 0) return 0;
	const value = totalBase + karma;
	let cost = (((2 * totalBase + karma + 1) * karma) / 2) * k.attribute;
	let extra = 0;
	let multiplier = 1;
	for (const i of forName(improvements, 'AttributeKarmaCost', abbrev, o))
		if (i.min <= value) extra += perLevel(i, totalBase, value);
	for (const i of forName(improvements, 'AttributeKarmaCostMultiplier', abbrev, o))
		if (i.min <= value) multiplier *= i.value / 100;
	cost = finish(cost, multiplier, extra);
	return Math.max(cost, 0);
}

/** Port of Attribute.Core.cs: UpgradeKarmaCost: karma for the next point, or -1 at the maximum. */
export function attributeUpgradeKarmaCost(
	abbrev: string,
	value: number,
	totalMaximum: number,
	k: Pick<KarmaCosts, 'attribute'>,
	improvements: readonly Improvement[],
	o: CostOptions = {}
): number {
	if (value >= totalMaximum) return -1;
	const cost = value === 0 ? k.attribute : (value + 1) * k.attribute;
	let extra = 0;
	let multiplier = 1;
	for (const i of forName(improvements, 'AttributeKarmaCost', abbrev, o))
		if (inRange(i, value + 1)) extra += i.value;
	for (const i of forName(improvements, 'AttributeKarmaCostMultiplier', abbrev, o))
		if (inRange(i, value + 1)) multiplier *= i.value / 100;
	return Math.max(finish(cost, multiplier, extra), Math.min(1, k.attribute));
}

/**
 * Port of Skill.cs: UpgradeKarmaCost and KnowledgeSkill.cs: UpgradeKarmaCost: karma for the next
 * level of a skill, or -1 at its maximum. A knowledge skill's KnowledgeSkillKarmaCostMinimum
 * (Jack of All Trades) sets the least it costs.
 */
export function skillUpgradeKarmaCost(
	skill: CostSkill & { totalBaseRating: number; ratingMaximum: number; knowledge: boolean },
	k: Pick<
		KarmaCosts,
		'newActiveSkill' | 'improveActiveSkill' | 'newKnowledgeSkill' | 'improveKnowledgeSkill'
	>,
	improvements: readonly Improvement[],
	o: CostOptions = {}
): number {
	const rating = skill.totalBaseRating;
	if (rating >= skill.ratingMaximum) return -1;
	const optionsCost = skill.knowledge
		? rating === 0
			? k.newKnowledgeSkill
			: k.improveKnowledgeSkill
		: rating === 0
			? k.newActiveSkill
			: k.improveActiveSkill;
	const cost = rating === 0 ? optionsCost : (rating + 1) * optionsCost;
	const next = rating + 1;
	let minOverride = Infinity;
	if (skill.knowledge)
		for (const name of [skill.name, skill.category])
			for (const i of forName(improvements, 'KnowledgeSkillKarmaCostMinimum', name, o))
				if (inRange(i, next)) minOverride = Math.min(minOverride, standardRound(i.value));
	let extra = 0;
	let multiplier = 1;
	const own = skill.knowledge ? 'KnowledgeSkillKarmaCost' : 'ActiveSkillKarmaCost';
	for (const [type, name] of [
		[own, skill.name],
		['SkillCategoryKarmaCost', skill.category]
	] as const)
		for (const i of forName(improvements, type, name, o)) if (inRange(i, next)) extra += i.value;
	for (const [type, name] of [
		[`${own}Multiplier` as const, skill.name],
		['SkillCategoryKarmaCostMultiplier' as const, skill.category]
	] as const)
		for (const i of forName(improvements, type, name, o))
			if (inRange(i, next)) multiplier *= i.value / 100;
	return Math.max(
		finish(cost, multiplier, extra),
		minOverride !== Infinity ? minOverride : Math.min(1, optionsCost)
	);
}

/** Port of SkillGroup.cs: UpgradeKarmaCost: karma for the group's next level, or -1. */
export function skillGroupUpgradeKarmaCost(
	group: CostGroup & { rating: number; ratingMaximum: number },
	k: Pick<KarmaCosts, 'newSkillGroup' | 'improveSkillGroup'>,
	improvements: readonly Improvement[],
	o: CostOptions = {}
): number {
	const rating = group.rating;
	let cost: number;
	let optionsCost: number;
	if (rating === 0) cost = optionsCost = k.newSkillGroup;
	else if (group.ratingMaximum > rating) {
		optionsCost = k.improveSkillGroup;
		cost = (rating + 1) * optionsCost;
	} else return -1;
	let extra = 0;
	let multiplier = 1;
	for (const i of groupImprovements(group, improvements, o, false))
		if (inRange(i, rating + 1)) extra += i.value;
	for (const i of groupImprovements(group, improvements, o, true))
		if (inRange(i, rating + 1)) multiplier *= i.value / 100;
	return Math.max(finish(cost, multiplier, extra), Math.min(1, optionsCost));
}

/**
 * Skill points a skill's base levels and specializations cost. Port of Skill.cs and
 * KnowledgeSkill.cs: CurrentSpCost, with ActiveSkillPointCost (KnowledgeSkillPointCost) and
 * SkillCategoryPointCost improvements and their multipliers (School of Hard Knocks halves Street
 * knowledge, Uncouth doubles Social Active skills).
 */
export function skillPointCost(
	skill: CostSkill & { basePoints: number; specializations: number; knowledge: boolean },
	improvements: readonly Improvement[],
	o: CostOptions = {}
): number {
	const base = skill.basePoints;
	let cost = base + skill.specializations;
	let extra = 0;
	let multiplier = 1;
	const own = skill.knowledge ? 'KnowledgeSkillPointCost' : 'ActiveSkillPointCost';
	for (const [type, name] of [
		[own, skill.name],
		['SkillCategoryPointCost', skill.category]
	] as const)
		for (const i of forName(improvements, type, name, o))
			if (i.min <= base)
				extra += i.value * (Math.min(base, i.max === 0 ? Infinity : i.max) - i.min);
	for (const [type, name] of [
		[`${own}Multiplier` as const, skill.name],
		['SkillCategoryPointCostMultiplier' as const, skill.category]
	] as const)
		for (const i of forName(improvements, type, name, o))
			if (i.min <= base) multiplier *= i.value / 100;
	cost = finish(cost, multiplier, extra);
	return Math.max(cost, 0);
}

/** Multiply the cost by each improvement's value / 100, then StandardRound, and never below 0. */
function costWithMultipliers(base: number, multipliers: readonly Improvement[]): number {
	let multiplier = 1;
	for (const i of multipliers) multiplier *= i.value / 100;
	return Math.max(0, standardRound(multiplier !== 1 ? base * multiplier : base));
}

/**
 * Karma for a new spell of a category ("Spells", "Rituals" or "Preparations"): KarmaSpell plus
 * NewSpellKarmaCost improvements, times NewSpellKarmaCostMultiplier improvements.
 * Port of Chummer/Backend/Characters/Character.cs: SpellKarmaCost.
 */
export function spellKarmaCost(
	category: string,
	k: Pick<KarmaCosts, 'spell'>,
	improvements: readonly Improvement[],
	o: CostOptions = {}
): number {
	const base =
		k.spell +
		valueOf(improvements, 'NewSpellKarmaCost', {
			created: o.created,
			improvedName: category,
			includeNonImproved: true
		}).value;
	return costWithMultipliers(
		base,
		forName(improvements, 'NewSpellKarmaCostMultiplier', category, o)
	);
}

/**
 * Karma for a new complex form: KarmaNewComplexForm plus NewComplexFormKarmaCost improvements,
 * times NewComplexFormKarmaCostMultiplier improvements.
 * Port of Chummer/Backend/Characters/Character.cs: ComplexFormKarmaCost.
 */
export function complexFormKarmaCost(
	k: Pick<KarmaCosts, 'newComplexForm'>,
	improvements: readonly Improvement[],
	o: CostOptions = {}
): number {
	const base =
		k.newComplexForm +
		valueOf(improvements, 'NewComplexFormKarmaCost', { created: o.created }).value;
	return costWithMultipliers(
		base,
		valueOf(improvements, 'NewComplexFormKarmaCostMultiplier', { created: o.created }).used
	);
}
