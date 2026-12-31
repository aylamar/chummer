// SPDX-License-Identifier: GPL-3.0-or-later
// The dice roller. Port of Chummer/Forms/Utility Forms/DiceRoller.cs (cmdRollDice_Click,
// cmdReroll_Click, ProcessGremlins) and Chummer/Backend/Helpers/DiceRollerListViewItem.cs.
// The engine stays pure: callers pass the d6 source, so the web app can use crypto random numbers
// and tests can use fixed ones.
export type DiceMethod = 'Standard' | 'Large' | 'ReallyLarge';

export interface DiceOptions {
	dice: number;
	/** Standard (hits on 5+), Large (hits on 3+) or ReallyLarge (hits are the sum, 1 to hit). */
	method?: DiceMethod;
	/** Rule of six (Edge): sixes are rolled again. */
	ruleOf6?: boolean;
	/** Rush job: twos also count toward a glitch. */
	rushJob?: boolean;
	/** Cinematic gameplay: hits on 4+. */
	cinematic?: boolean;
	/** Variable glitch: a glitch needs more ones than hits. */
	variableGlitch?: boolean;
	/** Bubble die: roll one more die, for glitches only, when the pool is one short of glitching. */
	bubbleDie?: boolean;
	/** Gremlins rating: lowers the ones needed for a glitch. */
	gremlins?: number;
	/** Hits needed to succeed; 0 for an open test. */
	threshold?: number;
	/** The most hits that count. Left out when the test has no limit or the limit was pushed. */
	limit?: number;
}

export interface Die {
	result: number;
	hit: boolean;
	glitch: boolean;
	/** The bubble die: counts toward a glitch, never a hit. */
	bubble: boolean;
}

export interface DiceRoll {
	dice: Die[];
	hits: number;
	/** The hits that count: `hits`, or the limit when that is lower. */
	counted: number;
	glitch: boolean;
	criticalGlitch: boolean;
	/** Whether the hits met the threshold, when there is one. */
	success?: boolean;
	sum: number;
}

export class DiceError extends Error {}

/** A die result from 1 to 6. */
export type D6 = () => number;

function targets(o: DiceOptions): { target: number; glitchMin: number } {
	let glitchMin = o.rushJob ? 2 : 1;
	let target = o.cinematic ? 4 : 5;
	if (o.method === 'Large') target = 3;
	else if (o.method === 'ReallyLarge') {
		target = 1;
		// CHUMMER: Chummer sets GlitchMin to 7 here, which makes every die a glitch (IsGlitch is
		// Result <= GlitchMin). Summed pools are meant to be glitch-free, so no die glitches.
		glitchMin = 0;
	}
	return { target, glitchMin };
}

const die = (result: number, target: number, glitchMin: number, bubble = false): Die => ({
	result,
	// Port of DiceRollerListViewItem.IsHit and IsGlitch.
	hit: result >= target && !bubble,
	glitch: result <= glitchMin,
	bubble
});

function check(o: DiceOptions, d6: D6): () => number {
	if (!Number.isInteger(o.dice) || o.dice < 1 || o.dice > 200)
		throw new DiceError('Roll between 1 and 200 dice.');
	if (o.gremlins !== undefined && (!Number.isInteger(o.gremlins) || o.gremlins < 0))
		throw new DiceError('The Gremlins rating must be a whole number.');
	return () => {
		const r = d6();
		if (!Number.isInteger(r) || r < 1 || r > 6) throw new DiceError('A d6 must roll 1 to 6.');
		return r;
	};
}

function rollPool(n: number, o: DiceOptions, roll: () => number): number[] {
	const out: number[] = [];
	const explode = o.ruleOf6 && (o.method ?? 'Standard') === 'Standard';
	for (let i = 0; i < n; i++) {
		let r: number;
		do {
			r = roll();
			out.push(r);
		} while (explode && r === 6);
	}
	return out;
}

const hitsOf = (dice: Die[], o: DiceOptions) =>
	o.method === 'ReallyLarge'
		? dice.reduce((s, d) => s + d.result, 0)
		: dice.filter((d) => d.hit).length;

/** The ones (or twos) needed to glitch, at least 1. */
function glitchThreshold(o: DiceOptions, hits: number, pool: number): number {
	// CHUMMER: half the pool, rounded away from zero, so half or more ones glitch.
	const t = (o.variableGlitch ? hits + 1 : Math.ceil(pool / 2)) - (o.gremlins ?? 0);
	return Math.max(1, t);
}

function bubble(
	dice: Die[],
	o: DiceOptions,
	pool: number,
	threshold: number,
	roll: () => number
): void {
	const ones = dice.filter((d) => d.glitch).length;
	if (o.bubbleDie && (o.variableGlitch || (ones === threshold - 1 && pool % 2 === 0))) {
		const { target, glitchMin } = targets(o);
		dice.push(die(roll(), target, glitchMin, true));
	}
}

function finish(dice: Die[], o: DiceOptions, hits: number, glitch: boolean): DiceRoll {
	// Chummer's roller has no limits, so the player has to apply them; the app does it here. A
	// critical glitch still looks at the hits rolled.
	const counted = o.limit === undefined ? hits : Math.min(hits, Math.max(0, o.limit));
	return {
		dice,
		hits,
		counted,
		glitch,
		criticalGlitch: glitch && hits === 0,
		success: o.threshold ? counted >= o.threshold : undefined,
		sum: dice.reduce((s, d) => s + d.result, 0)
	};
}

/** Port of DiceRoller.cmdRollDice_Click: roll a pool and read hits and glitches. */
export function rollDice(o: DiceOptions, d6: D6): DiceRoll {
	const roll = check(o, d6);
	const { target, glitchMin } = targets(o);
	const dice = rollPool(o.dice, o, roll).map((r) => die(r, target, glitchMin));
	const hits = hitsOf(dice, o);
	// CHUMMER: the glitch threshold counts the dice asked for, not the extra Rule of Six dice.
	const threshold = glitchThreshold(o, hits, o.dice);
	bubble(dice, o, o.dice, threshold, roll);
	const ones = dice.filter((d) => d.glitch).length;
	return finish(dice, o, hits, ones >= threshold);
}

/**
 * Port of DiceRoller.cmdReroll_Click: keep the hits and roll the other dice again (Second
 * Chance). A glitch in the first roll stands.
 */
export function rerollMisses(prev: DiceRoll, o: DiceOptions, d6: D6): DiceRoll {
	const roll = check(o, d6);
	const { target, glitchMin } = targets(o);
	const before = prev.dice.filter((d) => !d.bubble).map((d) => die(d.result, target, glitchMin));
	const firstHits = hitsOf(before, o);
	const firstOnes = before.filter((d) => d.glitch).length;
	const glitched = firstOnes >= glitchThreshold(o, firstHits, before.length);
	const kept = before.filter((d) => d.hit);
	const misses = before.length - kept.length;
	if (misses === 0) throw new DiceError('Every die is a hit: there is nothing to reroll.');
	const dice = [...kept, ...rollPool(misses, o, roll).map((r) => die(r, target, glitchMin))];
	const hits = hitsOf(dice, o);
	if (glitched) return finish(dice, o, hits, true);
	const threshold = glitchThreshold(o, hits, dice.length);
	bubble(dice, o, dice.length, threshold, roll);
	return finish(dice, o, hits, dice.filter((d) => d.glitch).length >= threshold);
}

/**
 * Push the Limit after the roll (SR5 p. 56): the Edge dice are added to those on the table, only their
 * sixes are rolled again, and the limit no longer counts. Chummer's roller does not have this.
 */
export function pushRoll(prev: DiceRoll, o: DiceOptions, edge: number, d6: D6): DiceRoll {
	const all = pushedOptions(o, edge);
	const roll = check(all, d6);
	const { target, glitchMin } = targets(o);
	const dice = [
		...prev.dice.filter((d) => !d.bubble).map((d) => die(d.result, target, glitchMin)),
		...rollPool(edge, all, roll).map((r) => die(r, target, glitchMin))
	];
	const hits = hitsOf(dice, all);
	// The dice belong to the same test, so a glitch is counted anew over all of them.
	const threshold = glitchThreshold(all, hits, all.dice);
	bubble(dice, all, all.dice, threshold, roll);
	return finish(dice, all, hits, dice.filter((d) => d.glitch).length >= threshold);
}

/** What a roll was made with after `edge` dice are added to push the limit. */
export const pushedOptions = (o: DiceOptions, edge: number): DiceOptions => ({
	...o,
	dice: o.dice + edge,
	ruleOf6: true,
	limit: undefined
});

/**
 * The result of real dice, from the hits and ones the player counted. `glitched` is a glitch from
 * before the misses were rolled again, which stands.
 */
export function countDice(o: DiceOptions, hits: number, ones: number, glitched = false): DiceRoll {
	check(o, () => 1);
	if (![hits, ones].every((n) => Number.isInteger(n) && n >= 0))
		throw new DiceError('Hits and ones must be whole numbers.');
	// With the rule of six there can be more dice on the table than in the pool.
	if (!o.ruleOf6 && hits + ones > o.dice)
		throw new DiceError(
			`${o.dice === 1 ? 'There is only 1 die' : `There are only ${o.dice} dice`}: check the hits and ones.`
		);
	return finish([], o, hits, glitched || ones >= glitchThreshold(o, hits, o.dice));
}

/**
 * Port of DiceRoller.ProcessGremlins: the levels of the character's Gremlins quality. Leveled
 * qualities are stored once per level, so the levels are the copies.
 */
export function gremlinsRating(doc: { qualities: readonly { name: string }[] }): number {
	return doc.qualities.filter((x) => x.name.startsWith('Gremlins')).length;
}

/** Dice that are added up, such as for starting nuyen. */
export function sumDice(dice: number, d6: D6): { total: number; dice: number[] } {
	const roll = check({ dice }, d6);
	const rolled = Array.from({ length: dice }, roll);
	return { total: rolled.reduce((s, r) => s + r, 0), dice: rolled };
}

/** An initiative roll: the value plus 1d6 for each initiative die. */
export function rollInitiative(
	value: number,
	dice: number,
	d6: D6
): { total: number; dice: number[] } {
	const rolled = sumDice(dice, d6);
	return { ...rolled, total: value + rolled.total };
}
