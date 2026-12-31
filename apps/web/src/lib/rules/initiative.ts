// SPDX-License-Identifier: GPL-3.0-or-later
// The turn order of a combat. Chummer has no tracker for this; the rules are those of Shadowrun 5.
// Everyone rolls at the start of a combat turn and acts from the highest score down. After each
// pass all scores drop by 10, and whoever is still above 0 acts again. When nobody is, a new turn
// starts with new rolls.

/** What each pass takes off everyone's score. */
export const PASS_COST = 10;

export const MODES = ['physical', 'astral', 'ar', 'cold', 'hot'] as const;
/** Where a fighter acts, which decides the initiative they use. */
export type Mode = (typeof MODES)[number];
export const isMode = (v: string): v is Mode => MODES.includes(v as Mode);

export interface Initiative {
	value: number;
	dice: number;
}

export interface Fighter {
	id: string;
	/** Null until it is rolled for this turn. */
	score: number | null;
	/** Whether they have had their go in this pass. */
	acted: boolean;
	/** Seized the initiative: goes before everyone else until the turn ends. */
	seized: boolean;
	/** Knocked out or dying, so they are passed over. */
	down: boolean;
	/** For ties, in this order. */
	edge: number;
	reaction: number;
	intuition: number;
	/** A random number that settles what is still tied. */
	toss: number;
}

export interface Moment {
	turn: number;
	/** 0 while initiative is being rolled. */
	pass: number;
	/** The id of whoever is acting. */
	acting: string | null;
}

export type Step = Moment & {
	/**
	 * What comes next: a fighter in the same pass, a new pass, or a new turn. 'rolls' when someone
	 * has to roll before the turn can start, and 'none' when nobody is left to act.
	 */
	kind: 'fighter' | 'pass' | 'turn' | 'rolls' | 'none';
};

/** In the order they act, with those who have not rolled at the end. */
export function inOrder<F extends Fighter>(fighters: readonly F[]): F[] {
	return [...fighters].sort(
		(a, b) =>
			Number(a.score === null) - Number(b.score === null) ||
			Number(b.seized) - Number(a.seized) ||
			(b.score ?? 0) - (a.score ?? 0) ||
			b.edge - a.edge ||
			b.reaction - a.reaction ||
			b.intuition - a.intuition ||
			b.toss - a.toss ||
			(a.id < b.id ? -1 : 1)
	);
}

/** Those who still have to roll. */
export const unrolled = <F extends Fighter>(fighters: readonly F[]) =>
	fighters.filter((f) => f.score === null && !f.down);

/** What follows the current moment. Scores are the ones before it, also when a new pass starts. */
export function nextStep(now: Moment, fighters: readonly Fighter[]): Step {
	const up = fighters.filter((f) => !f.down);
	if (!up.length) return { ...now, kind: 'none' };
	if (now.pass === 0 && unrolled(up).length) return { ...now, kind: 'rolls' };
	/** The first in order who is above 0 once `less` is taken off. */
	const first = (list: Fighter[], less = 0) =>
		inOrder(list).find((f) => f.score !== null && f.score - less > 0)?.id;
	const waiting = first(up.filter((f) => !f.acted && f.id !== now.acting));
	if (waiting)
		return { kind: 'fighter', turn: now.turn, pass: Math.max(1, now.pass), acting: waiting };
	const again = now.pass > 0 ? first(up, PASS_COST) : undefined;
	if (again) return { kind: 'pass', turn: now.turn, pass: now.pass + 1, acting: again };
	return { kind: 'turn', turn: now.turn + 1, pass: 0, acting: null };
}

/** A moment of the fight and who had acted in its pass by then. */
export type Seen = Moment & { acted: string[] };

/**
 * The moment that players see. While someone acts whom they do not know of, it stays at the last one
 * they could see, as if that fighter took longer: neither a gap nor a pass gives the other one away.
 */
export function playersMoment(now: Seen, seen: Seen | null, known: ReadonlySet<string>): Seen {
	const { turn } = now;
	const knows = (id: string | null) => id !== null && known.has(id);
	const at =
		now.pass === 0 || knows(now.acting)
			? now
			: seen?.turn === turn
				? seen
				: // Nobody they know of has acted yet, so to them the turn has not started.
					{ turn, pass: 0, acting: null, acted: [] };
	return {
		turn,
		pass: at.pass,
		acting: knows(at.acting) ? at.acting : null,
		acted: at.acted.filter(knows)
	};
}

/** What is left of a score that Combat Paralysis halves (SR5 p. 80). */
export const halved = (score: number) => Math.ceil(score / 2);

/** What the passes before this one have taken off a roll. */
export const spent = (pass: number) => PASS_COST * Math.max(0, pass - 1);

/** A step to take back. */
export interface CombatUndo {
	turn: number;
	pass: number;
	acting: string | null;
	/** Those who had acted. */
	acted: string[];
	/** What players saw last before the step. */
	seen?: Seen | null;
	/** Whether the step started a new pass, which lowered every score. */
	lowered?: boolean;
	/** The scores that a new turn cleared, by fighter. */
	scores?: Record<string, { score: number | null; base: number; seized: boolean }>;
}
