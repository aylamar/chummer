// SPDX-License-Identifier: GPL-3.0-or-later
// Lifestyle costs with lifestyle qualities, roommates and LifestyleCost improvements.
// Port of Chummer/Backend/Equipment/Lifestyle.cs: CostPreSplit and GetTotalMonthlyCost, the
// advanced lifestyle points (TotalComforts, TotalArea, TotalSecurity, their maxima and TotalLP),
// and LifestyleQuality.cs: Cost, Multiplier, BaseMultiplier and ConvertToLifestyleQualityType.
import { evaluate, needsEvaluation } from '@chummer/expr';
import { numberOf, textOf, type RulesIndex, type XmlNodeJson } from '@chummer/data';
import type { Character } from './character.ts';
import type { Improvement } from './improvement.ts';

type Lifestyle = Character['lifestyles'][number];
type LifestyleQuality = Lifestyle['qualities'][number];

const num = (s: string | undefined): number => {
	if (!s) return 0;
	const n = Number(s);
	if (Number.isFinite(n)) return n;
	if (!needsEvaluation(s)) return 0;
	try {
		return evaluate(s);
	} catch {
		return 0;
	}
};

const lifestyleNode = (l: Lifestyle, rules: RulesIndex) =>
	(rules.find('lifestyle', '', l.baseLifestyle || l.name)?.node ?? l.snapshot) as
		XmlNodeJson | undefined;

const qualityNode = (q: LifestyleQuality, rules: RulesIndex) =>
	(rules.find('lifestyleQuality', q.sourceId, q.name)?.node ?? q.snapshot) as
		XmlNodeJson | undefined;

interface QualityCost {
	type: 'Positive' | 'Negative' | 'Contracts' | 'Entertainment';
	category: string;
	cost: number;
	multiplier: number;
	baseMultiplier: number;
}

function qualityCost(q: LifestyleQuality, rules: RulesIndex): QualityCost {
	const node = qualityNode(q, rules);
	const category = q.category ?? textOf(node, 'category') ?? '';
	const upper = category.toUpperCase();
	return {
		type:
			upper === 'NEGATIVE'
				? 'Negative'
				: upper === 'POSITIVE'
					? 'Positive'
					: upper === 'CONTRACTS'
						? 'Contracts'
						: 'Entertainment',
		category,
		cost: q.free ? 0 : num(textOf(node, 'cost')),
		multiplier: num(textOf(node, 'multiplier')),
		baseMultiplier: num(textOf(node, 'multiplierbaseonly'))
	};
}

/** The lifestyle's base cost (Lifestyle.Cost, from its record). */
export function lifestyleBaseCost(l: Lifestyle, rules: RulesIndex): number {
	const node: XmlNodeJson | undefined = lifestyleNode(l, rules);
	return num(textOf(node, 'cost'));
}

/** What one payment of a lifestyle covers. */
export type LifestyleIncrement = 'day' | 'week' | 'month';

/** Port of Lifestyle.cs: ConvertToLifestyleIncrement and IncrementType. A hospital charges by the day. */
export function lifestyleIncrement(l: Lifestyle, rules: RulesIndex): LifestyleIncrement {
	const text = textOf(lifestyleNode(l, rules), 'increment')?.toLowerCase();
	return text === 'day' || text === 'week' ? text : 'month';
}

/** Port of Lifestyle.cs: IncrementsRequiredForPermanent: paid this often, it is owned. */
const PERMANENT: Record<LifestyleIncrement, number> = { day: 3044, week: 435, month: 100 };

/** Most days, weeks or months one can be paid for; far more than it takes to own it. */
export const MAX_LIFESTYLE_PAID = 100_000;

/** Port of Lifestyle.cs: Purchased: bought for good, so nothing more is due. */
export const lifestylePurchased = (l: Lifestyle, rules: RulesIndex): boolean =>
	l.months >= PERMANENT[lifestyleIncrement(l, rules)];

export const LIFESTYLE_CATEGORIES = ['comforts', 'area', 'security'] as const;
export type LifestyleCategory = (typeof LIFESTYLE_CATEGORIES)[number];
/** lifestyles.xml tables for each category: comforts, neighborhoods and securities. */
const CATEGORY_TABLE: Record<LifestyleCategory, [string, string]> = {
	comforts: ['comforts', 'comfort'],
	area: ['neighborhoods', 'neighborhood'],
	security: ['securities', 'security']
};

export interface LifestylePoints {
	/** Comforts, area (neighborhood) and security: the base lifestyle's minimum, the points bought,
	 * what qualities add, the total and the most it may reach. */
	categories: Record<
		LifestyleCategory,
		{ base: number; points: number; qualities: number; total: number; maximum: number }
	>;
	/** The base lifestyle's lifestyle points (Lifestyle.LP). */
	lp: number;
	bonusLP: number;
	allowBonusLP: boolean;
	/** Points left (Lifestyle.TotalLP); below 0 is over budget. */
	totalLP: number;
}

/**
 * Advanced lifestyle points. Port of Lifestyle.Create (the comfort, neighborhood and security
 * minimums and limits), TotalComforts, TotalComfortsMaximum (and the area and security ones) and
 * TotalLP.
 */
export function lifestylePoints(l: Lifestyle, rules: RulesIndex): LifestylePoints {
	const node = lifestyleNode(l, rules);
	const base = l.baseLifestyle || l.name;
	const files = rules.bundle.files['lifestyles.xml'] ?? {};
	const qualities = l.qualities.filter((q) => !q.builtIn).map((q) => qualityNode(q, rules));
	const categories = {} as LifestylePoints['categories'];
	for (const c of LIFESTYLE_CATEGORIES) {
		const [section] = CATEGORY_TABLE[c];
		const row = (files[section] ?? []).find((r) => r.name === base)?.node;
		const fromQualities = qualities.reduce((n, q) => n + numberOf(q, c), 0);
		const points = l[c];
		const min = numberOf(row, 'minimum');
		categories[c] = {
			base: min,
			points,
			qualities: fromQualities,
			total: min + points + fromQualities,
			maximum:
				numberOf(row, 'limit') + qualities.reduce((n, q) => n + numberOf(q, `${c}maximum`), 0)
		};
	}
	const lp = numberOf(node, 'lp');
	const lpCosts = qualities.map((q) => numberOf(q, 'lp'));
	// HT 140: bonus LP (roommates, bonus LP and negative qualities) cannot exceed twice the base LP.
	const totalLP =
		lp -
		l.comforts -
		l.area -
		l.security +
		Math.min(l.roommates + l.bonusLP - lpCosts.reduce((n, x) => n + Math.min(x, 0), 0), 2 * lp) -
		lpCosts.reduce((n, x) => n + Math.max(x, 0), 0);
	return {
		categories,
		lp,
		bonusLP: l.bonusLP,
		allowBonusLP: (textOf(node, 'allowbonuslp') ?? '').toLowerCase() === 'true',
		totalLP
	};
}

export class LifestyleError extends Error {}

export interface LifestyleCommand {
	type: 'setLifestyle';
	id: string;
	styleType?: Lifestyle['styleType'];
	comforts?: number;
	area?: number;
	security?: number;
	bonusLP?: number;
}

/**
 * Change a lifestyle's type and advanced points. Port of the advanced lifestyle form
 * (frmSelectLifestyleAdvanced): points stay between 0 and the category's maximum, and the
 * lifestyle points may not run out.
 */
export function applyLifestyleCommand(doc: Character, cmd: LifestyleCommand, rules: RulesIndex) {
	const l = doc.lifestyles.find((x) => x.id === cmd.id);
	if (!l) throw new LifestyleError('Unknown lifestyle.');
	if (cmd.styleType !== undefined) {
		if (!['Standard', 'Advanced', 'BoltHole', 'Safehouse'].includes(cmd.styleType))
			throw new LifestyleError(`${String(cmd.styleType)} is not a kind of lifestyle.`);
		l.styleType = cmd.styleType;
	}
	const whole = (v: unknown, what: string) => {
		const n = Number(v);
		if (!Number.isInteger(n) || n < 0 || n > 99)
			throw new LifestyleError(`${what} must be a whole number from 0.`);
		return n;
	};
	for (const c of LIFESTYLE_CATEGORIES)
		if (cmd[c] !== undefined) l[c] = whole(cmd[c], c[0]!.toUpperCase() + c.slice(1));
	if (cmd.bonusLP !== undefined) l.bonusLP = whole(cmd.bonusLP, 'Bonus LP');
	if (l.styleType === 'Standard') {
		// CHUMMER: standard lifestyles have no points; switching back drops them.
		l.comforts = l.area = l.security = l.bonusLP = 0;
		return;
	}
	const p = lifestylePoints(l, rules);
	if (l.bonusLP && !p.allowBonusLP)
		throw new LifestyleError(`${l.baseLifestyle || l.name} does not allow bonus LP.`);
	for (const c of LIFESTYLE_CATEGORIES) {
		const x = p.categories[c];
		if (l[c] && x.total > x.maximum)
			throw new LifestyleError(`${c[0]!.toUpperCase() + c.slice(1)} can be at most ${x.maximum}.`);
	}
	if (p.totalLP < 0) throw new LifestyleError('That needs more lifestyle points than there are.');
}

/**
 * Cost of a lifestyle for a month, or for what its lifestyleIncrement says. Port of Lifestyle.cs:
 * GetTotalMonthlyCost without the once-off improvements. CHUMMER: the once-off ("once" condition)
 * LifestyleCost improvements are not ported.
 */
export function lifestyleMonthlyCost(
	doc: Character,
	l: Lifestyle,
	rules: RulesIndex,
	improvements: readonly Improvement[] = []
): number {
	const base = lifestyleBaseCost(l, rules);
	const qualities = l.qualities.filter((q) => !q.builtIn).map((q) => qualityCost(q, rules));
	let total = 0;
	if (!l.trustFund) {
		// CostPreSplit.
		let cost = base;
		let multiplier = 1;
		for (const q of qualities) if (q.baseMultiplier) multiplier *= 1 + q.baseMultiplier / 100;
		if (multiplier !== 1) cost *= multiplier;
		// Advanced lifestyle points: 10% each, plus the base lifestyle's cost per point.
		const points = l.area + l.comforts + l.security;
		if (points) {
			const node = lifestyleNode(l, rules);
			cost *= 1 + 0.1 * points;
			cost +=
				l.area * numberOf(node, 'costforarea') +
				l.comforts * numberOf(node, 'costforcomforts') +
				l.security * numberOf(node, 'costforsecurity');
		}
		const stage = (pick: (q: QualityCost) => boolean) => {
			let m = 1;
			let flat = 0;
			for (const q of qualities.filter(pick)) {
				if (q.multiplier) m *= 1 + q.multiplier / 100;
				flat += q.cost;
			}
			if (m !== 1) cost *= m;
			cost += flat;
		};
		stage((q) => q.type === 'Entertainment' && q.category.includes('Asset'));
		stage((q) => q.type !== 'Entertainment' && q.type !== 'Contracts');
		if (l.roommates > 0) cost *= 1 + 0.1 * l.roommates;
		total = Math.max(cost, 0);
		if (l.splitCost && l.roommates > 0) total /= l.roommates + 1;
	}
	// Character-based adjustments: dependents first, then metatype, then everything else.
	const dependents = new Set(
		doc.qualities.filter((q) => q.name.includes('Dependent')).map((q) => q.id)
	);
	let dep = 0;
	let meta = 0;
	let other = 1;
	const named = (i: Improvement) => !i.improvedName || i.improvedName === l.baseLifestyle;
	for (const i of improvements) {
		if (!i.enabled || i.condition === 'once' || !named(i)) continue;
		// BasicLifestyleCost applies to standard lifestyles only.
		if (
			i.type !== 'LifestyleCost' &&
			(i.type !== 'BasicLifestyleCost' || l.styleType !== 'Standard')
		)
			continue;
		if (i.source === 'Quality' && dependents.has(i.sourceName)) dep += i.value;
		else if (i.source === 'Heritage' || i.source === 'Metatype' || i.source === 'Metavariant')
			meta += i.value;
		else other *= 1 + i.value / 100;
	}
	if (dep) total *= 1 + dep / 100;
	if (meta) total *= 1 + meta / 100;
	if (other !== 1) total *= other;
	// Outings and services, then the percentage, then contracts.
	let contracts = 0;
	let outings = 0;
	let multiplier = 1;
	let baseMultiplier = 1;
	for (const q of qualities) {
		if (q.type === 'Contracts') contracts += q.cost;
		else if (q.type === 'Entertainment' && !q.category.includes('Asset')) {
			outings += q.cost;
			multiplier *= 1 + q.multiplier / 100;
			baseMultiplier *= 1 + q.baseMultiplier / 100;
		}
	}
	if (multiplier !== 1) total *= multiplier;
	total += outings;
	if (baseMultiplier !== 1) total += base * baseMultiplier;
	total *= l.percentage / 100;
	return total + contracts;
}
