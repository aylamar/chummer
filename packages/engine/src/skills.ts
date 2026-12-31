// SPDX-License-Identifier: GPL-3.0-or-later
// Skill ratings and dice pools. Port of Chummer/Backend/Skills/Skill.cs.
import { standardRound } from '@chummer/expr';
import { valueOf, type Improvement, type ImprovementType } from './improvement.ts';
import { penaltyParts, penaltySum, type TestPenalty } from './test-penalties.ts';

export interface SkillInput {
	/** Chummer's DictionaryKey: the name, plus " (specific)" for exotic skills. */
	name: string;
	/** Linked attribute abbreviation, e.g. "AGI". */
	attribute: string;
	category: string;
	group?: string;
	/** Points bought with skill points and karma (Chummer's BasePoints and KarmaPoints). */
	basePoints: number;
	karmaPoints: number;
	/** The skill group's ratings, when the skill belongs to one. */
	groupBase?: number;
	groupKarma?: number;
	knowledge?: boolean;
	/** <default> in skills.xml: whether the skill can be used untrained. */
	allowDefault?: boolean;
	nativeLanguage?: boolean;
	/** Disabled skills (e.g. a disabled skill group) have a pool of 0. */
	enabled?: boolean;
	/** A knowledge skill's id: what a saved knowsoft's improvement names. */
	id?: string;
}

export interface SkillSettings {
	maxSkillRating?: number;
	maxSkillRatingCreate?: number;
	maxKnowledgeSkillRating?: number;
	maxKnowledgeSkillRatingCreate?: number;
	strictSkillGroupsInCreateMode?: boolean;
	usePointsOnBrokenGroups?: boolean;
}

export interface SkillContext {
	improvements: readonly Improvement[];
	/** TotalValue of attributes by abbreviation. */
	attributeTotal: (abbrev: string) => number;
	created?: boolean;
	critter?: boolean;
	ignoreRules?: boolean;
	settings?: SkillSettings;
	woundModifier?: number;
	sustainingPenalty?: number;
	testPenalties?: readonly TestPenalty[];
	/** Tells the dice of foci apart. Only the best of them counts. */
	isFocus?: (i: Improvement) => boolean;
	/** Removes the defaulting penalty for this skill (a reflex recorder with the skill). */
	reflexRecorder?: boolean;
}

export interface SkillValues {
	name: string;
	base: number;
	karma: number;
	learnedRating: number;
	/** Learned rating plus rating improvements. */
	totalBaseRating: number;
	/** From hardwires, or activesofts within the skillwire and skillsoft access limits. */
	cyberwareRating: number;
	rating: number;
	ratingMaximum: number;
	canDefault: boolean;
	defaultModifier: number;
	poolModifiers: number;
	/** The part of poolModifiers that a focus adds. */
	focusDice: number;
	/** Dice pool with the linked attribute. Native languages have no pool (Infinity). */
	pool: number;
}

/**
 * Improvements that touch this skill, ignoring any with a condition.
 * Port of Skill.RelevantImprovements (without conditionals).
 * CHUMMER: Chummer adds up all foci. By the book only one adds its Force to a test (SR5 p. 318).
 */
export function relevantImprovements(
	skill: SkillInput,
	list: readonly Improvement[],
	useAttribute = skill.attribute,
	isFocus?: SkillContext['isFocus']
): Improvement[] {
	const name = skill.name;
	const out: Improvement[] = [];
	const excluded = (i: Improvement, ...names: (string | undefined)[]) =>
		names.some((n) => n && (i.exclude ?? '').includes(n));
	for (const i of list) {
		if (!i.enabled) continue;
		// CHUMMER: any condition, even "career", keeps an improvement out of the unconditional sum.
		if (i.condition?.trim()) continue;
		switch (i.type) {
			case 'SwapSkillAttribute':
			case 'SwapSkillSpecAttribute':
				if (i.target === name) out.push(i);
				break;
			case 'Skill':
			case 'SkillDisable':
			case 'SkillEnableMovement':
				if (i.improvedName === name) out.push(i);
				break;
			case 'BlockSkillDefault':
			case 'AllowSkillDefault':
				if (!i.improvedName || i.improvedName === name) out.push(i);
				break;
			case 'SkillGroup':
			case 'SkillGroupDisable':
				if (i.improvedName === skill.group && !excluded(i, name, skill.category)) out.push(i);
				break;
			case 'SkillCategory':
				if (i.improvedName === skill.category && !excluded(i, name)) out.push(i);
				break;
			case 'SkillAttribute':
				if (i.improvedName === useAttribute && !excluded(i, name)) out.push(i);
				break;
			case 'SkillLinkedAttribute':
				if (i.improvedName === skill.attribute && !excluded(i, name)) out.push(i);
				break;
			case 'SkillGroupCategoryDisable':
			case 'BlockSkillCategoryDefault':
				if (i.improvedName === skill.category) out.push(i);
				break;
			case 'BlockSkillGroupDefault':
				if (i.improvedName === skill.group) out.push(i);
				break;
			case 'EnhancedArticulation':
				if (
					skill.category === 'Physical Active' &&
					['BOD', 'AGI', 'REA', 'STR'].includes(skill.attribute)
				)
					out.push(i);
				break;
		}
	}
	const foci = isFocus ? out.filter((i) => !i.addToRating && i.value > 0 && isFocus(i)) : [];
	if (foci.length < 2) return out;
	const best = foci.reduce((a, b) => (b.value > a.value ? b : a));
	return out.filter((i) => i === best || !foci.includes(i));
}

const hasAny = (
	list: readonly Improvement[],
	type: ImprovementType,
	name?: string,
	ctx?: SkillContext
) =>
	valueOf(list, type, { improvedName: name, includeNonImproved: !!name, created: ctx?.created })
		.used.length > 0;

/**
 * Compute ratings and the dice pool of a skill. `useAttribute` is the one the pool uses in place of
 * the skill's own (Skill.PoolOtherAttribute).
 */
export function computeSkill(
	skill: SkillInput,
	ctx: SkillContext,
	useAttribute = skill.attribute
): SkillValues {
	const list = ctx.improvements;
	const s = ctx.settings ?? {};
	const o = { created: ctx.created };
	const relevant = relevantImprovements(skill, list, useAttribute, ctx.isFocus);

	// Port of RatingMaximum.
	const otherMax = relevant.filter((i) => i.type === 'Skill').reduce((n, i) => n + i.max, 0);
	const createMode = !ctx.created && !ctx.ignoreRules;
	const baseMax = skill.knowledge
		? createMode
			? (s.maxKnowledgeSkillRatingCreate ?? 6)
			: (s.maxKnowledgeSkillRating ?? 12)
		: createMode
			? (s.maxSkillRatingCreate ?? 6)
			: (s.maxSkillRating ?? 12);
	const ratingMaximum = baseMax + otherMax;

	// Port of FreeBase, FreeKarma, Base, Karma. A skill with no name gets no free levels: ValueOf
	// with an empty name would add up every SkillBase and SkillLevel improvement.
	const freeBase = skill.name
		? standardRound(valueOf(list, 'SkillBase', { ...o, improvedName: skill.name }).value)
		: 0;
	const freeKarma = skill.name
		? standardRound(valueOf(list, 'SkillLevel', { ...o, improvedName: skill.name }).value)
		: 0;
	const groupBase = skill.groupBase ?? 0;
	const groupKarma = skill.groupKarma ?? 0;
	const strictGroups = !!s.strictSkillGroupsInCreateMode && createMode;
	let base: number;
	if (groupBase > 0)
		base =
			strictGroups || !(s.usePointsOnBrokenGroups ?? false)
				? Math.min(groupBase + freeBase, ratingMaximum)
				: Math.min(groupBase + skill.basePoints + freeBase, ratingMaximum);
	else base = Math.min(skill.basePoints + freeBase, ratingMaximum);
	const karma =
		strictGroups && groupKarma > 0
			? groupKarma
			: Math.min(skill.karmaPoints + freeKarma + groupKarma, ratingMaximum);

	// Port of Bonus (unconditional): rating and pool modifiers.
	const bonus = (addToRating: boolean) =>
		standardRound(
			relevant
				.filter((i) => (i.addToRating ?? false) === addToRating)
				.reduce((n, i) => n + i.value, 0)
		);
	const learnedRating = karma + base;
	const totalBaseRating = learnedRating + bonus(true);

	// Port of CyberwareRating: hardwires win, then activesofts within skillwire limits.
	let cyberwareRating = 0;
	const hardwires = valueOf(list, 'Hardwire', { ...o, improvedName: skill.name }).used;
	if (hardwires.length) cyberwareRating = Math.max(...hardwires.map((i) => standardRound(i.value)));
	else if (skill.knowledge) {
		// Port of KnowledgeSkill.cs: CyberwareRating: knowsofts and linguasofts, within the jack's.
		const access = standardRound(valueOf(list, 'SkillsoftAccess', o).value);
		if (access > 0)
			for (const improvedName of [skill.name, skill.id])
				for (const i of improvedName ? valueOf(list, 'Skillsoft', { ...o, improvedName }).used : [])
					cyberwareRating = Math.max(cyberwareRating, Math.min(standardRound(i.value), access));
	} else {
		const limit = standardRound(
			Math.min(valueOf(list, 'Skillwire', o).value, valueOf(list, 'SkillsoftAccess', o).value)
		);
		if (limit > 0) {
			const softs = valueOf(list, 'Activesoft', { ...o, improvedName: skill.name }).used;
			const best = softs.length ? Math.max(0, ...softs.map((i) => standardRound(i.value))) : 0;
			cyberwareRating = Math.min(best, limit);
		}
	}
	const rating = Math.max(cyberwareRating, totalBaseRating);

	// Port of Default.
	let canDefault: boolean;
	if (
		relevant.some((i) =>
			['BlockSkillDefault', 'BlockSkillCategoryDefault', 'BlockSkillGroupDefault'].includes(i.type)
		)
	)
		canDefault = false;
	else if (!relevant.some((i) => i.type === 'AllowSkillDefault'))
		canDefault = (skill.allowDefault ?? true) && !(ctx.critter && rating === 0);
	else canDefault = true;

	// Port of DefaultModifier.
	let defaultModifier = -1;
	if (
		hasAny(list, 'RemoveSkillCategoryDefaultPenalty', skill.category, ctx) ||
		(skill.group && hasAny(list, 'RemoveSkillCategoryDefaultPenalty', skill.group, ctx)) ||
		hasAny(list, 'RemoveSkillDefaultPenalty', skill.name, ctx) ||
		(ctx.reflexRecorder && hasAny(list, 'ReflexRecorderOptimization', undefined, ctx))
	)
		defaultModifier = 0;

	// Port of PoolOtherAttribute.
	const poolModifiers = bonus(false);
	let pool: number;
	const attr = ctx.attributeTotal(useAttribute);
	const penalties =
		(ctx.woundModifier ?? 0) +
		(ctx.sustainingPenalty ?? 0) +
		penaltySum(penaltyParts(ctx.testPenalties, useAttribute, skill.category));
	if (skill.nativeLanguage) pool = Infinity;
	// Port of Skill.Enabled: a SkillDisable improvement (e.g. a tradition's) disables the skill.
	// CHUMMER: Chummer only stops the group from being raised (SkillGroup.IsDisabled). By the book the
	// character is unaware of every skill in it (Incompetent, SR5 p. 81), so none can be used.
	else if (
		skill.enabled === false ||
		attr <= 0 ||
		relevant.some((i) =>
			['SkillDisable', 'SkillGroupDisable', 'SkillGroupCategoryDisable'].includes(i.type)
		)
	)
		pool = 0;
	else if (rating > 0) pool = Math.max(0, rating + attr + poolModifiers + penalties);
	else pool = canDefault ? Math.max(0, attr + poolModifiers + defaultModifier + penalties) : 0;

	return {
		name: skill.name,
		base,
		karma,
		learnedRating,
		totalBaseRating,
		cyberwareRating,
		rating,
		ratingMaximum,
		canDefault,
		defaultModifier,
		poolModifiers,
		focusDice: ctx.isFocus
			? standardRound(
					relevant
						.filter((i) => !i.addToRating && i.value > 0 && ctx.isFocus!(i))
						.reduce((n, i) => n + i.value, 0)
				)
			: 0,
		pool
	};
}
