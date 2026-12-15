// SPDX-License-Identifier: GPL-3.0-or-later
// Lifestyle costs with lifestyle qualities, roommates and LifestyleCost improvements.
// Port of Chummer/Backend/Equipment/Lifestyle.cs: CostPreSplit and GetTotalMonthlyCost, and
// LifestyleQuality.cs: Cost, Multiplier, BaseMultiplier and ConvertToLifestyleQualityType.
import { evaluate, needsEvaluation } from '@chummer/expr';
import { textOf, type RulesIndex, type XmlNodeJson } from '@chummer/data';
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

interface QualityCost {
	type: 'Positive' | 'Negative' | 'Contracts' | 'Entertainment';
	category: string;
	cost: number;
	multiplier: number;
	baseMultiplier: number;
}

function qualityCost(q: LifestyleQuality, rules: RulesIndex): QualityCost {
	const node = rules.find('lifestyleQuality', q.sourceId, q.name)?.node;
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
	const node: XmlNodeJson | undefined = rules.find(
		'lifestyle',
		'',
		l.baseLifestyle || l.name
	)?.node;
	return num(textOf(node, 'cost'));
}

/**
 * Monthly cost of a lifestyle. Port of Lifestyle.cs: GetTotalMonthlyCost without the once-off
 * improvements. CHUMMER: advanced lifestyles' area, comforts and security points and the
 * once-off ("once" condition) LifestyleCost improvements are not ported; daily and weekly
 * increments are treated as months.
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
		// BasicLifestyleCost applies to standard lifestyles, which are all this port has.
		if (i.type !== 'LifestyleCost' && i.type !== 'BasicLifestyleCost') continue;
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
