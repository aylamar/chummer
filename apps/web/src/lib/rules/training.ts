// SPDX-License-Identifier: GPL-3.0-or-later
// Training in a campaign: advancement that takes in-game time. The character is not changed while it
// trains. What it trains is a career command, applied and paid for once the time is up. Chummer has
// no such thing. The times and limits are from Character Advancement (SR5 103-107), learning complex
// forms (SR5 252) and spells (SR5 299), and initiation (SR5 325). The GM can change the time of each.
import type { RulesIndex } from '@chummer/data';
import {
	applyCareerCommand,
	balances,
	buildSheet,
	collectImprovements,
	CommandError,
	type AnyCommand,
	type CareerCommand,
	type Character
} from '@chummer/engine';
import { addDays } from '#lib/campaign-dates.ts';
import { ATTRIBUTE_NAMES } from '#lib/components/attribute-names.ts';

/** One thing at a time, several at once, or advancement at once as in Chummer. */
export const TRAINING_MODES = ['one', 'several', 'off'] as const;
export type TrainingMode = (typeof TRAINING_MODES)[number];

/** The career commands that take training, with the fields each may have. */
const TRAINABLE = {
	improveAttribute: ['abbrev'],
	improveSkill: ['name'],
	improveKnowledgeSkill: ['id'],
	improveSkillGroup: ['name'],
	learnSpecialization: ['skill', 'name'],
	learnSpell: ['name', 'sourceId', 'extra'],
	learnComplexForm: ['name', 'sourceId', 'extra'],
	learnMartialArt: ['name', 'sourceId', 'parentId'],
	learnMetamagic: ['name', 'sourceId', 'parentId', 'art', 'enhancement'],
	initiate: ['group', 'ordeal', 'schooling']
} as const satisfies Partial<Record<CareerCommand['type'], readonly string[]>>;
export type TrainingCommand = Extract<CareerCommand, { type: keyof typeof TRAINABLE }>;

/** Edge takes no time to raise (SR5 105). */
export const isTrainable = (cmd: AnyCommand): cmd is TrainingCommand =>
	Object.hasOwn(TRAINABLE, cmd.type) && !(cmd.type === 'improveAttribute' && cmd.abbrev === 'EDG');

/** A command as it came over the network, with nothing in it that does not belong there. */
export function trainingCommand(input: unknown): TrainingCommand {
	const cmd = input as TrainingCommand | null;
	if (!cmd || typeof cmd !== 'object' || !isTrainable(cmd))
		throw new CommandError('That does not take training.');
	const fields: readonly string[] = TRAINABLE[cmd.type];
	return Object.fromEntries(
		Object.entries(cmd).flatMap(([k, v]: [string, unknown]) => {
			if (k === 'type' || (fields.includes(k) && typeof v === 'boolean')) return [[k, v]];
			return fields.includes(k) && typeof v === 'string' ? [[k, v.slice(0, 200)]] : [];
		})
	) as unknown as TrainingCommand;
}

export interface TrainingPlan {
	/** What it leads to, such as "Agility 5". */
	name: string;
	karma: number;
	/** Days it takes; null until its test is made (testOf), or when the GM has to say. */
	days: number | null;
	/** Whether someone teaches it, which `days` counts already. */
	instructor?: boolean;
}

export interface TrainingItem extends TrainingPlan {
	id: string;
	command: TrainingCommand;
	/** Days trained so far. */
	done: number;
	paused: boolean;
	/** Done, but waiting until there is enough karma. */
	delayed: boolean;
}

export const isFinished = (t: Pick<TrainingItem, 'days' | 'done'>) =>
	t.days !== null && t.done >= t.days;

/** Karma that is spoken for: it cannot be spent on anything else while the training lasts. */
export const karmaSetAside = (items: readonly TrainingItem[]) =>
	items.reduce((n, t) => n + t.karma, 0);

const WEEK = 7;
const MONTH = 30;
/** Days to learn a spell or complex form with one hit; more hits divide them. */
const LEARNING_DAYS = 12;
const INITIATION = 'Initiation grade';

/**
 * The test that decides how long something takes: the hits on a learning test, or the rolls of the
 * extended test to initiate. The book gives no time for submersion, so the GM sets that.
 */
export type TrainingTest = 'learn' | 'initiate';
export function testOf({
	command: { type },
	name
}: Pick<TrainingItem, 'command' | 'name'>): TrainingTest | null {
	if (type === 'learnSpell' || type === 'learnComplexForm') return 'learn';
	return type === 'initiate' && name.startsWith(INITIATION) ? 'initiate' : null;
}

/** Instructors teach skills. For spells they add dice to the learning test instead (SR5 299). */
export const isTeachable = ({ type }: TrainingCommand) =>
	type === 'improveSkill' || type === 'improveKnowledgeSkill';

/** Dependents add half to all training time (SR5 105-106), and an instructor takes a quarter off. */
function daysFor(doc: Pick<Character, 'qualities'>, days: number, instructor = false): number {
	const slow = doc.qualities.some((q) => /^Dependents? \(/.test(q.name));
	const all = slow ? days * 1.5 : days;
	return instructor ? Math.max(1, Math.floor(all * 0.75)) : Math.ceil(all);
}

/** Days that something takes once its test is made. `result` is what testOf() asks for. */
export function testedDays(
	doc: Pick<Character, 'qualities'>,
	test: TrainingTest,
	result: number
): number {
	return daysFor(doc, test === 'learn' ? LEARNING_DAYS / result : result * MONTH);
}
/** Days to raise a skill to a rating. */
const skillDays = (rating: number) => rating * (rating <= 4 ? 1 : rating <= 8 ? WEEK : 2 * WEEK);

/** Apply a command as training does: with karma that may still be missing. */
function advance(doc: Character, rules: RulesIndex, cmd: TrainingCommand): Character {
	let n = 0;
	return applyCareerCommand(doc, cmd, { rules, newId: () => `training-${++n}`, debt: true });
}

const cost = (from: Character, to: Character) => balances(from).karma - balances(to).karma;

function planOf(
	doc: Character,
	next: Character,
	rules: RulesIndex,
	cmd: TrainingCommand
): TrainingPlan {
	const karma = cost(doc, next);
	const sheet = () =>
		buildSheet(next, { rules, improvements: collectImprovements(next, rules).improvements });
	const plan = (name: string, days: number | null = null) => ({ name, karma, days });
	switch (cmd.type) {
		case 'improveAttribute': {
			const s = sheet();
			const { value } = [...s.attributes, ...s.specialAttributes].find(
				(a) => a.abbrev === cmd.abbrev
			)!;
			return plan(`${ATTRIBUTE_NAMES[cmd.abbrev] ?? cmd.abbrev} ${value}`, value * WEEK);
		}
		case 'improveSkill':
		case 'improveKnowledgeSkill': {
			const s = sheet();
			const skill =
				cmd.type === 'improveSkill'
					? s.skills.find((x) => x.name === cmd.name)!
					: s.knowledgeSkills.find((x) => x.id === cmd.id)!;
			return plan(`${skill.name} ${skill.rating}`, skillDays(skill.rating));
		}
		case 'improveSkillGroup': {
			const { rating } = sheet().skillGroups.find((g) => g.name === cmd.name)!;
			return plan(`${cmd.name} group ${rating}`, rating * 2 * WEEK);
		}
		case 'learnSpecialization': {
			const skill = next.knowledgeSkills.find((x) => x.id === cmd.skill)?.name ?? cmd.skill;
			return plan(`${skill} (${cmd.name.trim()})`, MONTH);
		}
		case 'initiate': {
			const { grade, technomancer } = next.initiationGrades.at(-1)!;
			return plan(`${technomancer ? 'Submersion grade' : INITIATION} ${grade}`);
		}
		default:
			return plan(cmd.name);
	}
}

/**
 * What training something would take. It counts as coming after everything already in training, so
 * two raises of one skill are two steps. Throws CommandError when it is not possible.
 */
export function planTraining(
	doc: Character,
	rules: RulesIndex,
	items: readonly TrainingItem[],
	cmd: TrainingCommand,
	instructor = false
): TrainingPlan {
	let from = doc;
	for (const t of items)
		try {
			from = advance(from, rules, t.command);
		} catch (e) {
			// It no longer fits the character, which its own entry says.
			if (!(e instanceof CommandError)) throw e;
		}
	const plan = planOf(from, advance(from, rules, cmd), rules, cmd);
	if (items.some((t) => t.name === plan.name))
		throw new CommandError(`${plan.name} is already in training.`);
	if (plan.days === null) return plan;
	const taught = instructor && isTeachable(cmd);
	return {
		...plan,
		days: daysFor(doc, plan.days, taught),
		...(taught ? { instructor: true } : {})
	};
}

/** Trainings of the same thing, which can only follow each other. */
const subject = ({ type, ...rest }: TrainingCommand) =>
	type.startsWith('improve') ? JSON.stringify([type, rest]) : type === 'initiate' ? type : null;

/** A raise that was started in the current downtime. */
export interface Raise {
	/** The id of its training. */
	id: string;
	/** What it raises (subject). */
	of: string;
}
/** How far one downtime can raise each (SR5 105-106). */
const LIMITS: Partial<Record<TrainingCommand['type'], [most: number, what: string]>> = {
	improveAttribute: [2, 'an attribute'],
	improveSkill: [3, 'a skill'],
	improveKnowledgeSkill: [3, 'a skill'],
	improveSkillGroup: [1, 'a skill group']
};

/** What counts towards the limits when a training is started. */
export const raiseOf = (id: string, cmd: TrainingCommand): Raise[] =>
	LIMITS[cmd.type] ? [{ id, of: subject(cmd)! }] : [];

/** Why this downtime cannot raise something any further, if so. */
export function pastLimit(raised: readonly Raise[], cmd: TrainingCommand): string | null {
	const limit = LIMITS[cmd.type];
	if (!limit) return null;
	const of = subject(cmd);
	if (raised.filter((r) => r.of === of).length < limit[0]) return null;
	return `One downtime can raise ${limit[1]} by ${limit[0]} at most. The GM starts the next downtime.`;
}

/** Trainings of one line follow each other; those of different lines go on at once. */
const lineOf = (t: TrainingItem, mode: TrainingMode) =>
	mode === 'several' ? (subject(t.command) ?? t.id) : '';

/**
 * Count the days from one day to another. Training goes in order: with one thing at a time, what is
 * left of the days goes to the next one. Paused ones and ones without a time wait.
 */
export function train(
	state: { training: TrainingItem[]; busy: string[] },
	from: string,
	to: string,
	mode: TrainingMode,
	leftOut = false
): { training: TrainingItem[]; busy: string[] } {
	const busy = state.busy.filter((d) => d > to);
	if (leftOut || to <= from)
		return { training: state.training, busy: to <= from ? state.busy : busy };
	const missed = state.busy.filter((d) => d > from && d <= to).length;
	const all = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) - missed;
	/** Days left, by subject when several things are trained at once. */
	const left = new Map<string, number>();
	const training = state.training.map((t) => {
		if (t.paused || t.days === null || isFinished(t)) return t;
		const line = lineOf(t, mode);
		const days = left.get(line) ?? all;
		const spent = Math.min(days, t.days - t.done);
		left.set(line, days - spent);
		return { ...t, done: t.done + spent };
	});
	return { training, busy };
}

/**
 * The day each training will be done if nothing changes, by id. Those that are over, paused or
 * without a time have none. `from` is the last day that was counted.
 */
export function trainingEnds(
	state: { training: readonly TrainingItem[]; busy: readonly string[] },
	from: string,
	mode: TrainingMode
): Map<string, string> {
	const busy = [...new Set(state.busy)].filter((d) => d > from).sort();
	/** Days of training up to the end of the last one, by line as in train(). */
	const needed = new Map<string, number>();
	const ends = new Map<string, string>();
	for (const t of state.training) {
		if (t.paused || t.days === null || isFinished(t)) continue;
		const line = lineOf(t, mode);
		const days = (needed.get(line) ?? 0) + t.days - t.done;
		needed.set(line, days);
		let end = addDays(from, days);
		for (const d of busy) if (d <= end) end = addDays(end, 1);
		ends.set(t.id, end);
	}
	return ends;
}

/** What waits once a training has ended. */
export interface Finished {
	id: string;
	name: string;
	/** What it costs now. */
	karma: number;
	/** Karma missing for it, after what comes before it. */
	short: number;
	/** Why it cannot be applied at all. */
	problem: string;
	delayed: boolean;
}

/**
 * Work through the trainings that have ended, in order: the ones there is karma for, and those in
 * `take`, which may put the character in debt.
 */
export function finishTraining(
	doc: Character,
	rules: RulesIndex,
	items: readonly TrainingItem[],
	take: ReadonlySet<string> = new Set()
): { finished: Finished[]; applied: TrainingItem[] } {
	const finished: Finished[] = [];
	const applied: TrainingItem[] = [];
	let from = doc;
	for (const t of items.filter(isFinished)) {
		const row = {
			id: t.id,
			name: t.name,
			karma: t.karma,
			short: 0,
			problem: '',
			delayed: t.delayed
		};
		finished.push(row);
		try {
			const next = advance(from, rules, t.command);
			const plan = planOf(from, next, rules, t.command);
			// Such as a skill that was raised some other way, or whose first step is still in training.
			if (plan.name !== t.name)
				throw new CommandError(`This would now lead to ${plan.name}, not ${t.name}.`);
			row.karma = plan.karma;
			if (plan.karma > 0) row.short = Math.max(0, -balances(next).karma);
			if (row.short && !take.has(t.id)) continue;
			from = next;
			applied.push(t);
		} catch (e) {
			if (!(e instanceof CommandError)) throw e;
			row.problem = e.message;
		}
	}
	return { finished, applied };
}

/** Whether the player should be asked about it: not while they wait for the karma. */
export const asksFor = (f: Finished) => !f.problem && !(f.delayed && f.short > 0);

/** Days in a row as ranges, for showing them. */
export function dayRanges(days: readonly string[]): { from: string; to: string }[] {
	const ranges: { from: string; to: string }[] = [];
	for (const d of [...new Set(days)].sort()) {
		const last = ranges.at(-1);
		if (last && addDays(last.to, 1) === d) last.to = d;
		else ranges.push({ from: d, to: d });
	}
	return ranges;
}
