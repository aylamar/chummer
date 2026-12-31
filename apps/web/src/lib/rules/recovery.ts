// SPDX-License-Identifier: GPL-3.0-or-later
// Healing by rest in a campaign, and how Insomnia gets in its way. Chummer has only the dice pools
// (recovery on the sheet). The tests are from Natural Recovery (SR5 207-209), Insomnia from SR5 81-82
// and the Edge a good night brings back from SR5 57. Nobody rolls here: a player or the GM says how
// it went, and the day a character will be well is an estimate from average rolls.
import {
	healingParts,
	penaltySum,
	type Character,
	type PoolPart,
	type Sheet
} from '@chummer/engine';
import { addDays, daysBetween, inside, isDate, LAST } from '#lib/campaign-dates.ts';

export type InsomniaLevel = 'Basic' | 'Full';
/** Hits that a character with Insomnia needs on Intuition + Willpower to sleep well. */
export const SLEEP_THRESHOLD = 4;

/** What of a character matters for its recovery. */
export interface Patient {
	physical: number;
	stun: number;
	/** Edge spent. */
	edge: number;
	/** Dice to recover from each kind of damage, before what `less` takes off. */
	dice: { physical: number; stun: number };
	/** What takes dice off both, and why. */
	less: PoolPart[];
	/** Intuition + Willpower. */
	sleepDice: number;
	insomnia: { id: string; level: InsomniaLevel } | null;
}

/** Rest that a character is taking. */
export interface Rest {
	since: string;
	/** The day of the next test against Physical damage. */
	next: string;
	/** How many tests against Stun damage were made on a day: each has one die less. */
	stunDay: string;
	stunTests: number;
}
/** The night that begins on a day. */
export interface Night {
	date: string;
	slept: boolean;
}
/** Dice that a doctor, a good bed or anything else adds to the healing tests, or takes off. */
export interface Care {
	dice: number;
	reason: string;
}
/** What a campaign keeps about a character's recovery. */
export interface RecoveryState {
	rest: Rest | null;
	/** Set by hand; gone once the character has healed. */
	care: Care | null;
	/** With Insomnia: how it slept, the latest last. */
	nights: Night[];
}
export const NO_RECOVERY: RecoveryState = { rest: null, care: null, nights: [] };
const MAX_NIGHTS = 60;

/** Some days later, but never outside the calendar. */
function after(day: string, days: number): string {
	// More days than there are in it would not even be a date.
	const to = addDays(day, Math.min(days, 3_000_000));
	return isDate(to) ? to : LAST;
}
const later = (a: string, b: string) => (a > b ? a : b);

export function insomniaOf(doc: {
	qualities: readonly { id: string; name: string }[];
}): Patient['insomnia'] {
	for (const q of doc.qualities) {
		const level = /^Insomnia \((Basic|Full)\)$/.exec(q.name)?.[1];
		if (level) return { id: q.id, level: level as InsomniaLevel };
	}
	return null;
}

/** Whether there is anything to follow, which can be told without the sheet. */
export const recovers = (doc: Pick<Character, 'qualities' | 'condition'>) =>
	doc.condition.physical > 0 || doc.condition.stun > 0 || !!insomniaOf(doc);

export function patientOf(sheet: Sheet): Patient {
	const attr = (a: string) => sheet.attributes.find((x) => x.abbrev === a)?.totalValue ?? 0;
	const { physical, stun, edge } = sheet.condition;
	return {
		...{ physical, stun, edge, dice: sheet.recovery },
		less: healingParts(sheet.testPenalties),
		sleepDice: attr('INT') + attr('WIL'),
		insomnia: insomniaOf(sheet)
	};
}

/** The chance of a good night: enough dice of 5 or 6. */
export function sleepChance(dice: number): number {
	if (dice < SLEEP_THRESHOLD) return 0;
	let miss = 0;
	for (let k = 0, ways = 1; k < SLEEP_THRESHOLD; k++) {
		miss += ways * (1 / 3) ** k * (2 / 3) ** (dice - k);
		ways = (ways * (dice - k)) / (k + 1);
	}
	return 1 - miss;
}

const nightOf = (state: RecoveryState, day: string) => state.nights.find((n) => n.date === day);

/** The patient with the dice that its care and what counts against it change. Care does not heal what rest never does. */
function cared(p: Patient, { care }: RecoveryState): Patient {
	const more = penaltySum(p.less) + (care?.dice ?? 0);
	const add = (n: number) => (n > 0 ? Math.max(0, n + more) : n);
	return { ...p, dice: { physical: add(p.dice.physical), stun: add(p.dice.stun) } };
}

/** Dice for the next test against Stun damage today. */
const stunDice = (p: Patient, state: RecoveryState, today: string) =>
	Math.max(0, p.dice.stun - (state.rest?.stunDay === today ? state.rest.stunTests : 0));

/** Whether a night without sleep keeps Stun damage from healing today. */
const sleepless = (p: Patient, state: RecoveryState, today: string) =>
	p.insomnia?.level === 'Full' && nightOf(state, today)?.slept === false;

/**
 * Days until the Stun damage is gone, on average; null when rest does not heal it. The rules do not
 * say what happens when the dice of the extended test run out: here it starts over the next day.
 */
function stunDays(p: Patient, state: RecoveryState, today: string): number | null {
	if (!p.stun) return 0;
	if (p.dice.stun <= 0) return null;
	const tonight = nightOf(state, today);
	const chance = p.insomnia && !tonight?.slept ? sleepChance(p.sleepDice) : 1;
	let lost = 0;
	let hours = 1;
	if (p.insomnia?.level === 'Full') {
		if (!chance) return null;
		// So many nights fail before the first good one.
		lost = (tonight && !tonight.slept ? 1 : 0) + (1 - chance) / chance;
	} else if (p.insomnia) hours = tonight ? (tonight.slept ? 1 : 2) : 2 - chance;
	let left = p.stun;
	let dice = lost ? p.dice.stun : stunDice(p, state, today);
	for (let day = 0; ; day++, dice = p.dice.stun)
		for (let tests = 1; dice > 0; tests++, dice--) {
			left -= dice / 3;
			if (left < 1e-9) return Math.floor(day + lost + (tests * hours) / 24);
		}
}

/** The day all damage will be gone with average rolls and no glitches; null when rest is not enough. */
function healedOn(p: Patient, state: RecoveryState, today: string): string | null {
	const stun = stunDays(p, state, today);
	if (stun === null) return null;
	const rested = after(today, stun);
	if (!p.physical) return rested;
	if (p.dice.physical <= 0) return null;
	const tests = Math.ceil(p.physical / (p.dice.physical / 3) - 1e-9);
	// No Physical damage heals while there is Stun damage.
	let first = state.rest?.next ?? after(today, 1);
	if (stun) first = later(first, after(rested, 1));
	return later(today, after(first, tests - 1));
}

/** Damage that heals. */
export interface HealingAhead {
	kind: 'healing';
	id: 'healing';
	physical: number;
	stun: number;
	/** Dice for the next test against each. */
	dice: { physical: number; stun: number };
	/** What adds up to the dice of the next test. */
	parts: PoolPart[];
	care: Care | null;
	/** What the character loses by itself, and why; already counted. */
	less: PoolPart[];
	/** Since when the character rests; null when it does not. */
	since: string | null;
	/** The day of the next test against Physical damage; null while there is none or Stun is in the way. */
	next: string | null;
	/** How many days of rest have no test yet. */
	tests: number;
	/** The estimated day all of it is gone, resting from now on; null when rest is not enough. */
	healed: string | null;
	/** Hours that each test against Stun damage takes. */
	hours: number;
	/** Whether a night without sleep keeps Stun damage from healing today. */
	sleepless: boolean;
	/** Whether the Insomnia test for today comes before the ones against Stun damage. */
	sleepFirst: boolean;
	/** Which test is next, so that none is recorded twice. */
	stamp: string;
	waiting: boolean;
}
/** Insomnia, and how the nights went. */
export interface InsomniaAhead {
	kind: 'insomnia';
	/** The id of the quality. */
	id: string;
	level: InsomniaLevel;
	dice: number;
	chance: number;
	/** Stun damage and spent Edge that a good night helps with. */
	stun: number;
	edge: number;
	nights: Night[];
	/** The next night to test for; null while nothing depends on it. */
	next: string | null;
	waiting: boolean;
}
export type RecoveryAhead = HealingAhead | InsomniaAhead;

const restStamp = (r: Rest | null) => (r ? `${r.next} ${r.stunDay} ${r.stunTests}` : '');

/** What a character has to recover from. */
export function recoveryAhead(own: Patient, state: RecoveryState, today: string): RecoveryAhead[] {
	const p = cared(own, state);
	const { rest } = state;
	const list: RecoveryAhead[] = [];
	const tonight = nightOf(state, today);
	if (p.physical || p.stun) {
		const next = rest && p.physical && !p.stun ? rest.next : null;
		const due = !!next && next <= today;
		const kept = sleepless(p, state, today);
		const dice = stunDice(p, state, today);
		list.push({
			...{ kind: 'healing', id: 'healing', physical: p.physical, stun: p.stun, next },
			dice: { physical: p.dice.physical, stun: dice },
			parts: [
				{ label: 'From the sheet', value: own.dice[p.stun ? 'stun' : 'physical'] },
				...own.less,
				...(state.care ? [{ label: state.care.reason || 'Bonus', value: state.care.dice }] : []),
				...(p.stun && dice < p.dice.stun
					? [{ label: 'Tests made today', value: dice - p.dice.stun }]
					: [])
			],
			care: state.care,
			less: own.less,
			since: rest?.since ?? null,
			tests: due ? daysBetween(next, today) + 1 : 0,
			healed: healedOn(p, state, today),
			hours: p.insomnia?.level === 'Basic' && tonight?.slept === false ? 2 : 1,
			sleepless: kept,
			sleepFirst: !!p.insomnia && p.stun > 0 && !tonight,
			stamp: restStamp(rest),
			waiting: due || (!!rest && p.stun > 0 && dice > 0 && !kept)
		});
	}
	if (p.insomnia) {
		const matters = p.stun > 0 || p.edge > 0;
		list.push({
			...{ kind: 'insomnia', ...p.insomnia, dice: p.sleepDice, chance: sleepChance(p.sleepDice) },
			...{ stun: p.stun, edge: p.edge, nights: state.nights },
			next: matters ? (tonight ? after(today, 1) : today) : null,
			waiting: matters && !tonight
		});
	}
	return list;
}

/** What a day of the calendar shows, by date. */
export function recoveryDays(a: RecoveryAhead): { date: string; text: string }[] {
	if (a.kind === 'insomnia')
		return [
			...a.nights.map((n) => ({ date: n.date, text: n.slept ? 'Slept well' : 'Slept badly' })),
			...(a.next ? [{ date: a.next, text: 'Insomnia test' }] : [])
		];
	// Without rest the day would move on with the date.
	if (!a.since) return [];
	return [
		...(a.next ? [{ date: a.next, text: 'Healing test' }] : []),
		...(a.healed ? [{ date: a.healed, text: 'Healed (estimate)' }] : [])
	];
}

export const startRest = (state: RecoveryState, today: string): RecoveryState => ({
	...state,
	rest: { since: today, next: after(today, 1), stunDay: today, stunTests: 0 }
});

/** How a test went. A critical glitch has no hits and adds `extra` boxes of damage. */
export interface HealingRoll {
	hits: number;
	glitch: 'none' | 'glitch' | 'critical';
	extra: number;
}
const healed = (boxes: number, r: HealingRoll) =>
	r.glitch === 'critical' ? boxes + r.extra : Math.max(0, boxes - r.hits);
/** With no damage left there is nothing to rest or care for. */
const resting = (state: RecoveryState, rest: Rest, damage: number): RecoveryState =>
	damage ? { ...state, rest } : { ...state, rest: null, care: null };

/** A test against Physical damage; undefined when none is due. Returns the damage that is left. */
export function healPhysical(
	p: Patient,
	state: RecoveryState,
	roll: HealingRoll,
	today: string
): { state: RecoveryState; physical: number } | undefined {
	const { rest } = state;
	if (!rest || !p.physical || p.stun || rest.next > today) return undefined;
	const physical = healed(p.physical, roll);
	// A glitch means that this day's healing took two.
	const next = after(rest.next, roll.glitch === 'none' ? 1 : 2);
	return { state: resting(state, { ...rest, next }, physical), physical };
}

/** A test against Stun damage; undefined when it cannot be made today. */
export function healStun(
	p: Patient,
	state: RecoveryState,
	roll: HealingRoll,
	today: string
): { state: RecoveryState; stun: number } | undefined {
	const { rest } = state;
	if (!rest || !p.stun || !stunDice(cared(p, state), state, today) || sleepless(p, state, today))
		return undefined;
	const stun = healed(p.stun, roll);
	const stunTests = (rest.stunDay === today ? rest.stunTests : 0) + 1;
	const now = { ...rest, stunDay: today, stunTests };
	return { state: resting(state, now, stun + p.physical), stun };
}

/** How a night went; undefined when that night is known already. Returns the Edge still spent. */
export function sleep(
	p: Patient,
	state: RecoveryState,
	night: Night
): { state: RecoveryState; edge: number } | undefined {
	if (nightOf(state, night.date)) return undefined;
	const nights = [...state.nights, night]
		.sort((a, b) => a.date.localeCompare(b.date))
		.slice(-MAX_NIGHTS);
	let { rest } = state;
	// The Stun damage stays for another day, and so does the Physical damage.
	if (rest && p.stun && !night.slept && p.insomnia?.level === 'Full')
		rest = { ...rest, next: later(rest.next, after(night.date, 2)) };
	return {
		state: { ...state, rest, nights },
		edge: night.slept ? Math.max(0, p.edge - 1) : p.edge
	};
}

const shiftRest = (rest: Rest, days: number): Rest => {
	const on = (day: string) => inside(addDays(day, days));
	return { ...rest, since: on(rest.since), next: on(rest.next), stunDay: on(rest.stunDay) };
};

/** Everything some days later, or earlier. The nights go along, so that tonight's stays tonight's. */
export const shiftRecovery = (state: RecoveryState, days: number): RecoveryState => ({
	...state,
	rest: state.rest && shiftRest(state.rest, days),
	nights: state.nights.map((n) => ({ ...n, date: inside(addDays(n.date, days)) }))
});

/**
 * Count the time between two days. Who rests is taken to rest all of it, except a character that is
 * left out, for whom no time passes.
 */
export function passRecovery(
	doc: Pick<Character, 'condition'>,
	state: RecoveryState,
	start: string,
	to: string,
	leftOut = false
): RecoveryState {
	const { rest } = state;
	if (!(doc.condition.physical || doc.condition.stun)) return { ...state, rest: null, care: null };
	if (!rest) return state;
	const days = leftOut ? Math.max(0, daysBetween(start, to)) : 0;
	return { ...state, rest: shiftRest(rest, days) };
}
