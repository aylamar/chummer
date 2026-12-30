// SPDX-License-Identifier: GPL-3.0-or-later
// Lifestyle costs with lifestyle qualities, roommates and LifestyleCost improvements.
// Port of Chummer/Backend/Equipment/Lifestyle.cs: CostPreSplit and GetTotalMonthlyCost, the
// advanced lifestyle points (TotalComforts, TotalArea, TotalSecurity, their maxima and TotalLP),
// and LifestyleQuality.cs: Cost, Multiplier, BaseMultiplier and ConvertToLifestyleQualityType.
import { evaluate, needsEvaluation } from '@chummer/expr';
import { numberOf, textOf, type RulesIndex, type XmlNodeJson } from '@chummer/data';
import type { Character } from './character.ts';
import { closeParts, type Formula, type Namer, type PoolPart } from './formulas.ts';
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
	name: string;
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
		name: q.name,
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
 * LifestyleCost improvements are not ported. `explain` collects the lines, one for each step.
 */
export function lifestyleMonthlyCost(
	doc: Character,
	l: Lifestyle,
	rules: RulesIndex,
	improvements: readonly Improvement[] = [],
	explain: { parts: PoolPart[]; nameOf: Namer } = { parts: [], nameOf: () => '' }
): number {
	const base = lifestyleBaseCost(l, rules);
	const line = (label: string, value: number) => {
		if (value) explain.parts.push({ label, value });
	};
	/** A line for each factor of a step, each worked out on what the ones before it leave. */
	const factors = (from: number, list: readonly { name: string; multiplier: number }[]) => {
		for (const { name, multiplier } of list) {
			line(`${name}, ${signedPercent(multiplier)}`, (from * multiplier) / 100);
			from *= 1 + multiplier / 100;
		}
	};
	line(l.baseLifestyle || l.name, base);
	const qualities = l.qualities.filter((q) => !q.builtIn).map((q) => qualityCost(q, rules));
	let total = 0;
	if (l.trustFund) line('Trust fund', -base);
	else {
		// CostPreSplit.
		let cost = base;
		let multiplier = 1;
		for (const q of qualities) if (q.baseMultiplier) multiplier *= 1 + q.baseMultiplier / 100;
		factors(
			cost,
			qualities.map((q) => ({ name: q.name, multiplier: q.baseMultiplier }))
		);
		if (multiplier !== 1) cost *= multiplier;
		// Advanced lifestyle points: 10% each, plus the base lifestyle's cost per point.
		const points = l.area + l.comforts + l.security;
		if (points) {
			const node = lifestyleNode(l, rules);
			line(`Comforts, area and security, ${signedPercent(10 * points)}`, cost * 0.1 * points);
			for (const c of LIFESTYLE_CATEGORIES)
				line(`${c[0]!.toUpperCase()}${c.slice(1)} ${l[c]}`, l[c] * numberOf(node, `costfor${c}`));
			cost *= 1 + 0.1 * points;
			cost +=
				l.area * numberOf(node, 'costforarea') +
				l.comforts * numberOf(node, 'costforcomforts') +
				l.security * numberOf(node, 'costforsecurity');
		}
		const stage = (pick: (q: QualityCost) => boolean) => {
			let m = 1;
			let flat = 0;
			factors(cost, qualities.filter(pick));
			for (const q of qualities.filter(pick)) {
				line(q.name, q.cost);
				if (q.multiplier) m *= 1 + q.multiplier / 100;
				flat += q.cost;
			}
			if (m !== 1) cost *= m;
			cost += flat;
		};
		stage((q) => q.type === 'Entertainment' && q.category.includes('Asset'));
		stage((q) => q.type !== 'Entertainment' && q.type !== 'Contracts');
		if (l.roommates > 0) {
			line(`Roommates, ${signedPercent(10 * l.roommates)}`, cost * 0.1 * l.roommates);
			cost *= 1 + 0.1 * l.roommates;
		}
		total = Math.max(cost, 0);
		line('Never below 0', total - cost);
		if (l.splitCost && l.roommates > 0) {
			line(`Split between ${l.roommates + 1}`, total / (l.roommates + 1) - total);
			total /= l.roommates + 1;
		}
	}
	// Character-based adjustments: dependents first, then metatype, then everything else.
	const dependents = new Set(
		doc.qualities.filter((q) => q.name.includes('Dependent')).map((q) => q.id)
	);
	let dep = 0;
	let meta = 0;
	let other = 1;
	const used: Record<'dep' | 'meta' | 'other', { name: string; multiplier: number }[]> = {
		...{ dep: [], meta: [], other: [] }
	};
	const named = (i: Improvement) => !i.improvedName || i.improvedName === l.baseLifestyle;
	for (const i of improvements) {
		if (!i.enabled || i.condition === 'once' || !named(i)) continue;
		// BasicLifestyleCost applies to standard lifestyles only.
		if (
			i.type !== 'LifestyleCost' &&
			(i.type !== 'BasicLifestyleCost' || l.styleType !== 'Standard')
		)
			continue;
		const step = { name: explain.nameOf(i), multiplier: i.value };
		if (i.source === 'Quality' && dependents.has(i.sourceName)) {
			dep += i.value;
			used.dep.push(step);
		} else if (i.source === 'Heritage' || i.source === 'Metatype' || i.source === 'Metavariant') {
			meta += i.value;
			used.meta.push(step);
		} else {
			other *= 1 + i.value / 100;
			used.other.push(step);
		}
	}
	// Dependents add up, and so do metatypes: each of them is a share of the same amount.
	for (const s of used.dep) factors(total, [s]);
	if (dep) total *= 1 + dep / 100;
	for (const s of used.meta) factors(total, [s]);
	if (meta) total *= 1 + meta / 100;
	factors(total, used.other);
	if (other !== 1) total *= other;
	// Outings and services, then the percentage, then contracts.
	let contracts = 0;
	let outings = 0;
	let multiplier = 1;
	let baseMultiplier = 1;
	const services = qualities.filter(
		(q) => q.type === 'Entertainment' && !q.category.includes('Asset')
	);
	factors(total, services);
	for (const q of qualities) {
		if (q.type === 'Contracts') contracts += q.cost;
		else if (services.includes(q)) {
			line(q.name, q.cost);
			outings += q.cost;
			multiplier *= 1 + q.multiplier / 100;
			baseMultiplier *= 1 + q.baseMultiplier / 100;
		}
	}
	if (multiplier !== 1) total *= multiplier;
	total += outings;
	if (baseMultiplier !== 1) {
		line('Services, on the base cost', base * baseMultiplier);
		total += base * baseMultiplier;
	}
	line(`Your share, ${l.percentage}%`, total * (l.percentage / 100 - 1));
	total *= l.percentage / 100;
	for (const q of qualities) if (q.type === 'Contracts') line(q.name, q.cost);
	return total + contracts;
}

/** A percentage with its sign: "+10%". */
const signedPercent = (n: number) => `${n > 0 ? '+' : ''}${Math.round(n * 100) / 100}%`;

/** What a lifestyle costs, to the cent, and how it adds up unless it is simply as listed. */
export function lifestyleCost(
	doc: Character,
	l: Lifestyle,
	rules: RulesIndex,
	improvements: readonly Improvement[],
	nameOf: Namer
): { cost: number; formula?: Formula } {
	const cents = (n: number) => Math.round(n * 100) / 100;
	const lines: PoolPart[] = [];
	const cost = cents(lifestyleMonthlyCost(doc, l, rules, improvements, { parts: lines, nameOf }));
	if (lines.length < 2) return { cost };
	const parts = lines.map((p) => ({ ...p, value: cents(p.value) })).filter((p) => p.value);
	return { cost, formula: { parts: closeParts(parts, cost), total: cost } };
}
