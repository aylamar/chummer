// SPDX-License-Identifier: GPL-3.0-or-later
// Magic, Resonance and Depth lost to Essence loss.
import { standardRound } from '@chummer/expr';
import { roundAwayFromZero } from './essence.ts';
import { improvement, valueOf, type Improvement } from './improvement.ts';

export const ESSENCE_LOSS_SOURCES = ['EssenceLoss', 'EssenceLossChargen'] as const;

export const isEssenceLoss = (i: Improvement): boolean =>
	(ESSENCE_LOSS_SOURCES as readonly string[]).includes(i.source);

export interface EssenceLossInput {
	/** Essence(true, "MAG"), Essence(true, "RES") and Essence(true, "DEP"). */
	essence: { MAG: number; RES: number; DEP: number };
	/** ESS.MetatypeMaximum. */
	metatypeMaximum: number;
	/** Character.EssenceAtSpecialStart; the metatype maximum when unknown. */
	essenceAtSpecialStart?: number;
	improvements: readonly Improvement[];
	created: boolean;
	essenceDecimals?: number;
	dontRoundEssenceInternally?: boolean;
}

/**
 * The Attribute improvements that take Essence loss off MAG, MAGAdept, RES and DEP: the maximum
 * drops by the metatype maximum less the Essence left, the minimum by the Essence at the start
 * of the special attribute less the Essence left, each times SpecialAttBurn and
 * SpecialAttTotalBurnMultiplier and then StandardRound.
 * Port of Chummer/Backend/Characters/Character.cs: RefreshEssenceLossImprovements, the create
 * mode branch with the default settings.
 * CHUMMER: in career mode Chummer keeps the loss from creation and adds only what is lost since,
 * never gives minima back when Essence returns, and burns karma levels and power points that no
 * longer fit. The document keeps no record of that history, so career mode recomputes the loss
 * from the Essence left, which is the same unless Essence went back up. The house rules
 * ESSLossReducesMaximumOnly and SpecialKarmaCostBasedOnShownValue, and Cyberadept Daemon, are not
 * applied.
 */
export function essenceLossImprovements(input: EssenceLossInput): Improvement[] {
	const list = input.improvements;
	const o = { created: input.created };
	let burn = 1;
	for (const i of valueOf(list, 'SpecialAttBurn', o).used) burn -= 1 - i.value / 100;
	let totalBurn = 1;
	for (const i of valueOf(list, 'SpecialAttTotalBurnMultiplier', o).used)
		totalBurn *= i.value / 100;
	const round = (n: number) =>
		input.dontRoundEssenceInternally ? n : roundAwayFromZero(n, input.essenceDecimals ?? 2);
	const start = input.essenceAtSpecialStart ?? input.metatypeMaximum;
	const loss = (from: number, ess: number) => standardRound((from - round(ess)) * burn * totalBurn);
	const source = 'EssenceLossChargen' as const;
	const out: Improvement[] = [];
	// `|| 0` keeps -0 out of the improvements.
	const add = (name: string, min: number, max: number) =>
		out.push(
			improvement({
				type: 'Attribute',
				source,
				sourceName: '',
				improvedName: name,
				min: min || 0,
				max: max || 0
			})
		);
	const magMax = loss(input.metatypeMaximum, input.essence.MAG);
	const magMin = loss(start, input.essence.MAG);
	if (magMax !== 0 || magMin !== 0) {
		add('MAG', -magMin, -magMax);
		add('MAGAdept', -magMin, -magMax);
	}
	const resMax = loss(input.metatypeMaximum, input.essence.RES);
	const resMin = loss(start, input.essence.RES);
	if (resMax !== 0 || resMin !== 0) add('RES', -resMin, -resMax);
	const depMax = loss(input.metatypeMaximum, input.essence.DEP);
	const depMin = loss(start, input.essence.DEP);
	if (depMax !== 0 || depMin !== 0) add('DEP', -depMin, -depMax);
	return out;
}
