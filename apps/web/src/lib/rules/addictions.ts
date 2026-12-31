// SPDX-License-Identifier: GPL-3.0-or-later
// Addictions over time in a campaign: when a character craves what it is addicted to, and when the
// drugs it takes call for an Addiction Test. Chummer has neither. Cravings and what withdrawal does
// are from the Addiction quality (SR5 77-78), the tests from Substance Abuse and Addiction
// (SR5 414-415). Nobody rolls here: a player or the GM says how it went.
import type { RulesIndex } from '@chummer/data';
import { drugStats, type Character, type TestPenalty } from '@chummer/engine';
import { addDays, addUnits, daysBetween, inside, LAST, type Unit } from '#lib/campaign-dates.ts';

interface LevelRules {
	/** How often the craving comes. */
	every: [number, Unit];
	often: string;
	/** Doses, or hours of the habit, that satisfy it. */
	doses: number;
	/** Dice lost on Mental or Physical tests in withdrawal. */
	penalty: number;
	/** Dice lost on Social Tests at any time. */
	social: number;
}
export const LEVELS = {
	Mild: { every: [1, 'month'], often: 'once a month', doses: 1, penalty: 2, social: 0 },
	Moderate: { every: [2, 'week'], often: 'every two weeks', doses: 1, penalty: 4, social: 0 },
	Severe: { every: [1, 'week'], often: 'once a week', doses: 2, penalty: 4, social: 2 },
	Burnout: { every: [1, 'day'], often: 'every day', doses: 3, penalty: 6, social: 3 }
} as const satisfies Record<string, LevelRules>;
export type AddictionLevel = keyof typeof LEVELS;

/** What a campaign keeps about one Addiction quality. */
export interface Craving {
	/** The day of the next craving; one that has passed waits for an answer. */
	next: string;
	/** Since when they have gone without: the last fix, or when time was first counted. */
	clean: string;
	/** The day withdrawal began; null when they are not in it. */
	withdrawal: string | null;
}

/** A drug that is being taken, up to its Addiction Test. */
export interface DrugUse {
	name: string;
	rating: number;
	threshold: number;
	/** Physiological, Psychological or Both. */
	type: string;
	/** The first and last day it was taken. */
	since: string;
	last: string;
}

export interface AddictionState {
	/** By the id of the quality. One that is not in it is counted from today on. */
	cravings: Record<string, Craving>;
	drugs: DrugUse[];
}
export const NO_ADDICTIONS: AddictionState = { cravings: {}, drugs: [] };

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The Addiction qualities. Those of a Dry Addict bring no cravings. */
function addictionsOf(doc: Character) {
	return doc.qualities.flatMap((q) => {
		const level = /^Addiction \((\w+)\)$/.exec(q.name)?.[1];
		return level && Object.hasOwn(LEVELS, level)
			? [{ id: q.id, substance: q.extra?.trim() ?? '', level: level as AddictionLevel }]
			: [];
	});
}

const step = (level: AddictionLevel, from: string, n = 1) => {
	const [count, unit] = LEVELS[level].every;
	return inside(addUnits(from, unit, n * count));
};

const fresh = (level: AddictionLevel, day: string): Craving => ({
	next: step(level, day),
	clean: day,
	withdrawal: null
});

/**
 * What the core rulebook lists as addictive besides the drugs of the data, with the Addiction Rating and
 * threshold (SR5 414). They are in the mind, as BTLs are (SR5 413), where the book does not say.
 */
const HABITS: Record<string, [rating: number, threshold: number]> = {
	alcohol: [3, 2],
	soykaf: [1, 2],
	dreamchip: [6, 1],
	moodchip: [6, 2],
	personafix: [7, 2],
	tripchip: [8, 3],
	'hot-sim': [3, 1],
	simsense: [2, 1],
	skillwires: [5, 2]
};
/** The habit in what a player typed, such as "Tripchips" or "BTL (Moodchip)". */
function habitNamed(text: string) {
	const key = text.toLowerCase().replace(/hot sim/g, 'hot-sim');
	const found = Object.entries(HABITS).find(([name]) => key.includes(name));
	if (!found) return undefined;
	const [rating, threshold] = found[1];
	return { name: text.trim(), rating, threshold, type: 'Psychological' };
}

/** What the rules say of a drug: one on the character, which may be its own, or one in the rules. */
function drugNamed(doc: Character, rules: RulesIndex, name: string) {
	const own = doc.drugs.find((d) => same(d.name, name));
	// The quality's drug is typed in by hand, so its capitals may differ.
	const record = own
		? undefined
		: rules.bundle.files['drugs.xml']?.drugs?.find((r) => same(r.name, name));
	if (!own && !record) return habitNamed(name);
	const s = drugStats(
		own ?? {
			...{ id: '', sourceId: record!.id, name: record!.name, grade: 'Standard' },
			...{ qty: 0, active: false, components: [] }
		},
		rules
	);
	return {
		name: s.name,
		rating: s.addictionRating,
		threshold: s.addictionThreshold,
		type: s.addictionType
	};
}

/**
 * Where taking a drug stands on a day; null once it was left alone for long enough. The test comes
 * after 11 - Addiction Rating weeks. Each week without the drug lowers its threshold by 1, taking it
 * again resets that, and at 0 there is no test (SR5 414).
 */
export function drugStatus(d: DrugUse, today: string) {
	const test = inside(addDays(d.since, 7 * Math.max(0, 11 - d.rating)));
	const off = inside(addDays(d.last, 7 * d.threshold));
	const avoidable = off <= test;
	if (avoidable && off <= today) return null;
	const weeks = Math.floor(Math.max(0, daysBetween(d.last, today < test ? today : test)) / 7);
	return {
		test,
		threshold: d.threshold - weeks,
		/** Without another dose there is no test from this day on; null when it comes sooner. */
		off: avoidable ? off : null,
		waiting: test <= today
	};
}

/** Someone took a drug: its use is counted, and it is a fix for whoever is addicted to it. */
export function takeDrug(
	doc: Character,
	rules: RulesIndex,
	state: AddictionState,
	name: string,
	today: string
): AddictionState {
	const cravings = { ...state.cravings };
	for (const a of addictionsOf(doc))
		if (same(a.substance, name)) cravings[a.id] = fresh(a.level, today);
	const kept = state.drugs.filter((d) => drugStatus(d, today));
	const taken = kept.find((d) => same(d.name, name));
	if (taken) {
		// Once the test is due, another dose changes nothing about it.
		const counts = !drugStatus(taken, today)!.waiting && taken.last < today;
		return {
			cravings,
			drugs: counts ? kept.map((d) => (d === taken ? { ...d, last: today } : d)) : kept
		};
	}
	const drug = drugNamed(doc, rules, name);
	// What has no threshold addicts nobody.
	const use = drug && drug.threshold > 0 ? [{ ...drug, since: today, last: today }] : [];
	return { cravings, drugs: [...kept, ...use] };
}

export const CRAVING_ANSWERS = ['fix', 'resisted', 'withdrawal'] as const;
export type CravingAnswer = (typeof CRAVING_ANSWERS)[number];

/** How a craving went. Undefined when the character no longer has that addiction. */
export function answerCraving(
	doc: Character,
	rules: RulesIndex,
	state: AddictionState,
	id: string,
	answer: CravingAnswer,
	today: string
): AddictionState | undefined {
	const a = addictionsOf(doc).find((x) => x.id === id);
	if (!a) return undefined;
	const now = state.cravings[id] ?? fresh(a.level, today);
	const set = (c: Craving, s = state) => ({ ...s, cravings: { ...s.cravings, [id]: c } });
	if (answer === 'fix')
		return set(
			fresh(a.level, today),
			a.substance ? takeDrug(doc, rules, state, a.substance, today) : state
		);
	if (answer === 'withdrawal') return set({ ...now, withdrawal: now.withdrawal ?? today });
	// Only a fix ends withdrawal.
	return now.withdrawal ? state : set({ ...now, next: step(a.level, today) });
}

/** Correct the day of the next craving. Undefined when the character no longer has that addiction. */
export function moveCraving(
	doc: Character,
	state: AddictionState,
	id: string,
	next: string,
	today: string
): AddictionState | undefined {
	const a = addictionsOf(doc).find((x) => x.id === id);
	if (!a) return undefined;
	const now = state.cravings[id] ?? fresh(a.level, today);
	return { ...state, cravings: { ...state.cravings, [id]: { ...now, next } } };
}

/** Everything some days later, or earlier: as many days are left of it when the date moves too. */
export function shiftAddictions({ cravings, drugs }: AddictionState, days: number): AddictionState {
	const on = (day: string) => inside(addDays(day, days));
	return {
		cravings: Object.fromEntries(
			Object.entries(cravings).map(([id, c]) => {
				const withdrawal = c.withdrawal && on(c.withdrawal);
				return [id, { next: on(c.next), clean: on(c.clean), withdrawal }];
			})
		),
		drugs: drugs.map((d) => ({ ...d, since: on(d.since), last: on(d.last) }))
	};
}

/**
 * Count the time between two days. For a character that is left out it stands still: everything moves
 * on by as many days, except those before `start`, which were counted already.
 */
export function passAddictions(
	doc: Character,
	state: AddictionState,
	from: string,
	start: string,
	to: string,
	leftOut = false
): AddictionState {
	const days = leftOut ? Math.max(0, daysBetween(start, to)) : 0;
	const cravings = Object.fromEntries(
		addictionsOf(doc).map((a) => [a.id, state.cravings[a.id] ?? fresh(a.level, from)])
	);
	const moved = shiftAddictions({ cravings, drugs: state.drugs }, days);
	return { ...moved, drugs: moved.drugs.filter((d) => drugStatus(d, to)) };
}

/** A craving to come, or withdrawal. */
export interface AddictionAhead extends Craving {
	kind: 'craving';
	/** The id of the quality. */
	id: string;
	/** What it is to; '' when the quality does not say. */
	substance: string;
	level: AddictionLevel;
	/** Physiological, Psychological or Both. */
	type: string;
	/** What a Withdrawal Test has to reach; null when that is not known. */
	threshold: number | null;
	/** From when an Addiction Test may end the addiction; null when its rating is not known. */
	quit: string | null;
	waiting: boolean;
}
/** A drug that is taken, and when its Addiction Test comes. */
export interface DrugAhead extends Omit<DrugUse, 'since'> {
	kind: 'drug';
	id: string;
	/** The day of the test. */
	next: string;
	off: string | null;
	waiting: boolean;
}
export type Ahead = AddictionAhead | DrugAhead;

/** What the rules do not know as a drug is a habit, such as gambling or BTLs, which is in the mind. */
const kindOf = (drug: { type: string } | undefined) => drug?.type || 'Psychological';

/**
 * The dice that addictions take off tests (SR5 77-78). In withdrawal those are Mental or Physical
 * tests, by what the drug does. A severe or burnout addiction costs dice on Social Tests at any time.
 */
export function addictionPenalties(
	doc: Character,
	rules: RulesIndex,
	/** Null outside a campaign, where nobody says whether they are in withdrawal. */
	state: AddictionState | null
): TestPenalty[] {
	return addictionsOf(doc).flatMap((a) => {
		const { penalty, social } = LEVELS[a.level];
		const out: TestPenalty[] = [];
		if (state?.cravings[a.id]?.withdrawal) {
			const type = kindOf(a.substance ? drugNamed(doc, rules, a.substance) : undefined);
			const label = `${a.substance || 'Addiction'} withdrawal`;
			if (type !== 'Physiological') out.push({ label, kind: 'Mental', value: -penalty });
			if (type !== 'Psychological') out.push({ label, kind: 'Physical', value: -penalty });
		}
		// CHUMMER: the quality takes these off for burnout by itself, but its data leaves severe out.
		if (social && a.level !== 'Burnout')
			out.push({
				label: [a.level, a.substance, 'addiction'].filter(Boolean).join(' '),
				kind: 'Social',
				value: -social
			});
		return out;
	});
}

/** The cravings and Addiction Tests that a character has ahead or waiting. */
export function addictionsAhead(
	doc: Character,
	rules: RulesIndex,
	state: AddictionState,
	today: string
): Ahead[] {
	const cravings = addictionsOf(doc).map((a): AddictionAhead => {
		const c = state.cravings[a.id] ?? fresh(a.level, today);
		const drug = a.substance ? drugNamed(doc, rules, a.substance) : undefined;
		return {
			...{ kind: 'craving', ...a, ...c },
			type: kindOf(drug),
			threshold: drug?.threshold || null,
			// Staying clean takes as many weeks as the Addiction Rating (SR5 415).
			quit: drug?.rating ? inside(addDays(c.clean, 7 * drug.rating)) : null,
			waiting: !c.withdrawal && c.next <= today
		};
	});
	const drugs = state.drugs.flatMap(({ since, ...d }): DrugAhead[] => {
		const s = drugStatus({ since, ...d }, today);
		if (!s) return [];
		const { test: next, threshold, off, waiting } = s;
		return [{ kind: 'drug', id: d.name, ...d, threshold, next, off, waiting }];
	});
	return [...cravings, ...drugs];
}

/**
 * The days from one to another to show it on. A craving comes round again; one that waits does so
 * counted from today, when it is answered. Daily ones show on the first day only.
 */
export function addictionDays(a: Ahead, today: string, from: string, to: string): string[] {
	if (a.kind === 'craving' && a.withdrawal) return [];
	const days = [a.next];
	if (a.kind === 'craving' && a.level !== 'Burnout') {
		const base = a.waiting ? today : a.next;
		for (let n = 1, day; (day = step(a.level, base, n)) <= to && day < LAST; n++) days.push(day);
	}
	return days.filter((d) => d >= from && d <= to);
}
