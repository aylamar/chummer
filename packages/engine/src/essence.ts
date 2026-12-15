// SPDX-License-Identifier: GPL-3.0-or-later
// Essence cost of cyberware and bioware.
// Port of Chummer/Backend/Equipment/Cyberware.cs: CalculatedESS and
// GetCalculatedESSPrototypeInvariantCoreAsync.
import { evaluate, needsEvaluation, processFixedValues } from '@chummer/expr';
import { valueOf, type Improvement, type ImprovementType } from './improvement.ts';

/** Chummer's fixed ids for the essence hole and anti-hole placeholders. */
export const ESSENCE_HOLE_ID = 'b57eadaa-7c3b-4b80-8d79-cbbd922c1196';
export const ESSENCE_ANTIHOLE_ID = '961eac53-0c43-4b19-8741-2872177a3a4c';

export interface WareEssence {
	sourceId: string;
	/** The <ess> expression from the data, e.g. "Rating * 0.1" or "FixedValues(2,3,5)". */
	ess: string;
	rating: number;
	minRating?: number;
	kind: 'Cyberware' | 'Bioware';
	category?: string;
	/** The grade's essence multiplier (<ess> of the grade in cyberware.xml or bioware.xml). */
	gradeEssence: number;
	/** Part of a cyberware suite: 10% cheaper. */
	suite?: boolean;
	/** Essence discount in percent (Chummer's ESSDiscount). */
	essenceDiscount?: number;
	/** <forcegrade> from the data; "None" means grade improvements do not apply. */
	forceGrade?: string;
	geneware?: boolean;
	/** A child that adds its cost to its parent (<addtoparentess />). */
	addToParentEss?: boolean;
	prototypeTranshuman?: boolean;
	extraAdditiveMultiplier?: number;
	extraMultiplicativeMultiplier?: number;
	children?: readonly WareEssence[];
}

export interface EssenceSettings {
	essenceDecimals?: number;
	dontRoundEssenceInternally?: boolean;
	/** EssenceModifierPostExpression, "{Modifier}" by default. */
	essenceModifierPostExpression?: string;
}

export interface EssenceContext {
	improvements: readonly Improvement[];
	created?: boolean;
	/** Attribute totals for {BOD} and the like in the expression. */
	attributeTotal?: (abbrev: string) => number;
	settings?: EssenceSettings;
}

/** Round half away from zero to a number of decimals, as decimal.Round(..., AwayFromZero). */
export function roundAwayFromZero(n: number, decimals: number): number {
	const f = 10 ** decimals;
	// toFixed trims binary noise such as 0.35 * 100 = 34.99999...
	const scaled = Number((Math.abs(n) * f).toFixed(8));
	return (Math.sign(n) * Math.round(scaled)) / f;
}

const fill = (expr: string, w: WareEssence, ctx: EssenceContext) =>
	expr
		.replaceAll('{MinRating}', String(w.minRating ?? 0))
		.replaceAll('MinRating', String(w.minRating ?? 0))
		.replaceAll('{Rating}', String(w.rating))
		.replaceAll('Rating', String(w.rating))
		.replace(/\{(\w+)\}/g, (_, a: string) => String(ctx.attributeTotal?.(a) ?? 0));

function evalOr(expr: string, fallback: number): number {
	try {
		return evaluate(expr);
	} catch {
		return fallback;
	}
}

/** Whether the character has Prototype Transhuman. */
export const isPrototypeTranshuman = (ctx: EssenceContext): boolean =>
	valueOf(ctx.improvements, 'PrototypeTranshuman', { created: ctx.created }).used.length > 0;

/**
 * Essence of one piece of ware and the children that add to it, ignoring prototype transhuman.
 * Port of GetCalculatedESSPrototypeInvariant.
 */
export function wareEssencePrototypeInvariant(
	w: WareEssence,
	ctx: EssenceContext,
	gradeEssence = w.gradeEssence,
	isChild = false
): number {
	if (isChild && !w.addToParentEss) return 0;
	const id = w.sourceId.toLowerCase();
	if (id === ESSENCE_HOLE_ID) return w.rating / 100;
	if (id === ESSENCE_ANTIHOLE_ID) return w.rating / -100;
	const o = { created: ctx.created };
	const list = ctx.improvements;

	const ess = fill(processFixedValues(w.ess || '0', w.rating), w, ctx);
	let value = needsEvaluation(ess) ? evalOr(ess, 0) : Number(ess) || 0;

	let multiplier = gradeEssence + (w.extraAdditiveMultiplier ?? 0);
	let total = w.extraMultiplicativeMultiplier ?? 1;
	if (w.suite) multiplier -= 0.1;
	if (w.essenceDiscount) total *= 1 - w.essenceDiscount * 0.01;

	const update = (base: ImprovementType | undefined, tot: ImprovementType | undefined) => {
		if (base) for (const i of valueOf(list, base, o).used) multiplier -= 1 - i.value / 100;
		if (tot) for (const i of valueOf(list, tot, o).used) total *= i.value / 100;
	};
	// CHUMMER: the condition reads ForceGrade != "None" || IsGeneware; ware with a forced grade of
	// "None" (from qualities and the like) ignores the essence cost improvements.
	if (w.forceGrade !== 'None' || w.geneware) {
		if (w.geneware) update('GenetechEssMultiplier', undefined);
		else if (w.kind === 'Cyberware') {
			update('CyberwareEssCost', 'CyberwareTotalEssMultiplier');
			if (!ctx.created)
				update('CyberwareEssCostNonRetroactive', 'CyberwareTotalEssMultiplierNonRetroactive');
		} else {
			update('BiowareEssCost', 'BiowareTotalEssMultiplier');
			if (!ctx.created)
				update('BiowareEssCostNonRetroactive', 'BiowareTotalEssMultiplierNonRetroactive');
			if (w.category === 'Basic') update('BasicBiowareEssCost', undefined);
		}
	}
	let modifier = Math.max(0, multiplier * total);
	const post = ctx.settings?.essenceModifierPostExpression;
	if (post && post !== '{Modifier}') {
		const expr = fill(post.replaceAll('{Modifier}', String(modifier)), w, ctx);
		modifier = needsEvaluation(expr) ? evalOr(expr, modifier) : Number(expr) || modifier;
	}
	value *= modifier;
	if (!ctx.settings?.dontRoundEssenceInternally)
		value = roundAwayFromZero(value, ctx.settings?.essenceDecimals ?? 2);

	const proto = isPrototypeTranshuman(ctx);
	for (const c of w.children ?? [])
		if (c.addToParentEss && !(proto && c.prototypeTranshuman))
			value += wareEssencePrototypeInvariant(c, ctx, gradeEssence, true);
	return value;
}

/** Essence of one top-level piece of ware. Port of Cyberware.CalculatedESS. */
export function wareEssence(w: WareEssence, ctx: EssenceContext): number {
	if (w.prototypeTranshuman && isPrototypeTranshuman(ctx)) return 0;
	return wareEssencePrototypeInvariant(w, ctx);
}
