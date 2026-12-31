// SPDX-License-Identifier: GPL-3.0-or-later
// Passing time in a campaign: day-job pay, lifestyle costs and training. When the GM moves the date
// on, what falls due or is done waits on each character until its player confirms it or the GM books
// it for them. The sums are in rules/dues.ts and rules/training.ts; nothing of them is stored on the
// character until then.
import { formatNumber, nuyen } from '#lib/rules/numbers.ts';
import { and, asc, eq, gt, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import {
	balances,
	CommandError,
	expenseDate,
	gremlinsRating,
	parseCharacter,
	type AnyCommand,
	type Character
} from '@chummer/engine';
import type { RulesIndex } from '@chummer/data';
import {
	addDays,
	daysBetween,
	inside,
	isDate,
	later,
	mediumDate,
	monthName,
	timeStamp,
	UNITS,
	type Unit
} from '#lib/campaign-dates.ts';
import { addictionsAhead, passAddictions, shiftAddictions } from '#lib/rules/addictions.ts';
import {
	anyDue,
	canSettle,
	countTime,
	DEFAULT_PAY,
	dropDues,
	dueFrom,
	duesOf,
	duesStamp,
	FAME,
	JOBS,
	shiftDues,
	type Dues,
	type PayRates,
	type TimeState,
	upcomingDues
} from '#lib/rules/dues.ts';
import {
	asksFor,
	finishTraining,
	isFinished,
	isTeachable,
	karmaSetAside,
	pastLimit,
	planTraining,
	raiseOf,
	testedDays,
	testOf,
	train,
	trainingCommand,
	type Finished,
	type Raise,
	type TrainingItem,
	type TrainingMode,
	type TrainingPlan,
	type TrainingTest
} from '#lib/rules/training.ts';
import {
	passRecovery,
	patientOf,
	recovers,
	recoveryAhead,
	shiftRecovery,
	type Patient
} from '#lib/rules/recovery.ts';
import { awardCommands, awardText, withAwards, type WaitingAward } from '#lib/rules/awards.ts';
import { managedCampaign, runs } from './campaign-access.ts';
import { recordBooking } from './campaign-catchup.ts';
import { CampaignError } from './campaigns.ts';
import { getCharacter, logBroken, type CharacterRow, type Viewer } from './characters.ts';
import * as schema from './db/schema.ts';
import { editCharacter } from './edit.ts';
import type { PackStorage } from './rules/storage.ts';
import { edgeOf, rulesFor, sheetFor } from './sheets.ts';
import type { AppDb } from './users.ts';

const { campaigns, campaignCharacters: members, characters } = schema;
type Member = typeof members.$inferSelect;

export const ratesOf = (pay: unknown): PayRates => (pay as PayRates | null) ?? DEFAULT_PAY;

/** A campaign the viewer runs, with its rates of pay and how training works. */
async function managed(db: AppDb, viewer: Viewer, id: string) {
	const c = await managedCampaign(db, viewer, id);
	return { ...c, rates: ratesOf(c.pay), mode: c.training as TrainingMode };
}

/** Why time does nothing for a character, if so. */
const outside = (row: Pick<CharacterRow, 'career' | 'rulesetId'>) =>
	!row.career ? 'creation' : !row.rulesetId ? 'ruleset' : null;

/** Null, with a line in the log, when something about a character cannot be worked out. */
function unlessBroken<T>(id: string, run: () => T): T | null {
	try {
		return run();
	} catch (e) {
		logBroken(id, e);
		return null;
	}
}

/**
 * The characters in a campaign, or those of one player in it, with what is needed to count their
 * time.
 */
async function membersOf(db: AppDb, storage: PackStorage, campaignId: string, ownerId?: string) {
	const rows = await db
		.select({ member: members, row: characters, player: schema.user.username })
		.from(members)
		.innerJoin(characters, eq(characters.id, members.characterId))
		.leftJoin(schema.user, eq(schema.user.id, characters.ownerId))
		.where(
			and(
				eq(members.campaignId, campaignId),
				eq(members.status, 'member'),
				ownerId ? eq(characters.ownerId, ownerId) : undefined
			)
		)
		.orderBy(asc(characters.name), asc(characters.id));
	const list: {
		member: Member;
		row: CharacterRow;
		player: string | null;
		skipped: ReturnType<typeof outside>;
		/** Null for one that cannot be read, which does not stop the others. */
		doc: Character | null;
		rules: RulesIndex;
	}[] = [];
	for (const r of rows)
		list.push({
			...r,
			skipped: outside(r.row),
			doc: unlessBroken(r.row.id, () => parseCharacter(r.row.doc)),
			rules: await rulesFor(db, storage, r.row)
		});
	return list;
}

/** What the dice roller has to know of a character to spend Edge on a test. */
export interface RollerNeeds {
	edge: { total: number; spent: number };
	gremlins: number;
}

/**
 * What day jobs will pay and lifestyles will cost, the cravings and Addiction Tests to come, and
 * what there is to recover from, for everyone in a campaign or for one player's characters. The
 * caller checks who may see it.
 */
export async function aheadFor(
	db: AppDb,
	storage: PackStorage,
	c: { id: string; today: string; pay: unknown },
	ownerId?: string
) {
	const list = await membersOf(db, storage, c.id, ownerId);
	const each = <T>(run: (doc: Character, rules: RulesIndex, member: Member) => T[]) =>
		list.flatMap(({ row, member, skipped, doc, rules }) => {
			if (skipped || !doc) return [];
			const found = unlessBroken(row.id, () => run(doc, rules, member)) ?? [];
			return found.map((x) => ({ ...x, characterId: row.id, character: row.name }));
		});
	/** The dice to recover need the whole sheet, so only for those who have something to recover from. */
	const patients = new Map<Member, { patient: Patient; roller: RollerNeeds }>();
	for (const { row, member, skipped, doc } of list)
		if (!skipped && doc && recovers(doc))
			try {
				const sheet = await sheetFor(db, storage, row);
				const edge = { total: edgeOf(sheet), spent: sheet.condition.edge };
				patients.set(member, {
					patient: patientOf(sheet),
					roller: { edge, gremlins: gremlinsRating(sheet) }
				});
			} catch (e) {
				logBroken(row.id, e);
			}
	return {
		dues: each((doc, rules, m) => upcomingDues(doc, rules, m, c.today, ratesOf(c.pay))),
		addictions: each((doc, rules, m) => addictionsAhead(doc, rules, m.addictions, c.today)),
		recovery: each((_doc, _rules, m) => {
			const found = patients.get(m);
			if (!found) return [];
			const { patient, roller } = found;
			return recoveryAhead(patient, m.recovery, c.today).map((r) => ({ ...r, roller }));
		})
	};
}

/** What the campaign keeps about a character: the money side, its training and its health. */
type State = TimeState &
	Pick<Member, 'training' | 'busy' | 'raised' | 'awards' | 'addictions' | 'recovery'>;
/** The part of it that waits to be confirmed. */
type Booked = Omit<State, 'raised' | 'addictions' | 'recovery'>;

interface Waiting {
	/** Karma and nuyen from the GM that going back to an earlier version took away. */
	awards: WaitingAward[];
	dues: Dues;
	/** Trainings that have ended. */
	finished: Finished[];
	/** Whether there is anything to ask the player. */
	asks: boolean;
	/** Different when something else would be booked than what was shown. */
	stamp: string;
}

function waitingOn(
	doc: Character,
	rules: RulesIndex,
	state: Booked,
	today: string,
	rates: PayRates
): Waiting {
	// They are booked first, so they can pay for the rest.
	const rich = withAwards(doc, state.awards);
	const dues = { ...duesOf(rich, rules, state, today, rates), balance: balances(doc).nuyen };
	const { finished } = finishTraining(rich, rules, state.training);
	return {
		awards: state.awards,
		dues,
		finished,
		asks: !!state.awards.length || anyDue(dues) || finished.some(asksFor),
		stamp: [
			...state.awards.map((a) => a.id),
			duesStamp(dues),
			...finished.map((f) => `${f.id}:${f.karma}:${f.short}:${f.problem}`)
		].join('|')
	};
}

/** What a GM should know waits on a character. */
export function gmTasks(
	doc: Character,
	rules: RulesIndex,
	state: Booked,
	c: { today: string; pay: unknown }
) {
	const waiting = waitingOn(doc, rules, state, c.today, ratesOf(c.pay));
	const unpaid = waiting.finished.filter((f) => f.short);
	const last = unpaid.at(-1);
	// Each says what it lacks by itself, so for all of them count the karma there is only once.
	const there = last ? last.karma - last.short : 0;
	return {
		/** Something is to be confirmed, or a training waits to be told how long it takes. */
		waits: waiting.asks || state.training.some((t) => t.days === null),
		/** Nuyen missing for lifestyles, and karma for training that is done. */
		shortNuyen: waiting.dues.short,
		shortKarma: unpaid.reduce((n, f) => n + f.karma, 0) - there
	};
}

/** The state after time has passed, from the day it is in the campaign to a later one. */
function pass(
	doc: Character,
	rules: RulesIndex,
	state: State,
	from: string,
	to: string,
	c: { rates: PayRates; mode: TrainingMode },
	leftOut = false
): State {
	const { awards } = state;
	// After the date was set back, the days that were counted before do not count again.
	const start = state.settled && state.settled > from ? state.settled : from;
	return {
		awards,
		...countTime(doc, rules, state, from, to, c.rates, leftOut),
		...train(state, start, to, c.mode, leftOut),
		// Days without training, such as a run, come between one downtime and the next.
		raised: state.busy.some((d) => d > start && d <= to) ? [] : state.raised,
		addictions: passAddictions(doc, state.addictions, from, start, to, leftOut),
		recovery: passRecovery(doc, state.recovery, start, to, leftOut)
	};
}

export interface TimeRow {
	id: string;
	name: string;
	player: string | null;
	/** Time does nothing for a character in creation, without a ruleset, or that cannot be read. */
	skipped: 'creation' | 'ruleset' | 'broken' | null;
	/** Null when skipped. */
	waiting: Waiting | null;
	karma: number;
	training: TrainingItem[];
	/** Days without training still to come. */
	busy: string[];
}

export interface CampaignTime {
	id: string;
	name: string;
	today: string;
	rates: PayRates;
	mode: TrainingMode;
	/** The day looked at: a later one shows what moving there would do. */
	to: string;
	characters: TimeRow[];
}

/** What waits on every character today, or would once it is the day `to`. */
export async function campaignTime(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	id: string,
	to?: string | null
): Promise<CampaignTime> {
	const c = await managed(db, viewer, id);
	const day = to && isDate(to) && to > c.today ? to : c.today;
	const list = await membersOf(db, storage, id);
	return {
		id: c.id,
		name: c.name,
		today: c.today,
		rates: c.rates,
		mode: c.mode,
		to: day,
		characters: list.map(({ member, row, player, skipped, doc, rules }): TimeRow => {
			const known = unlessBroken(row.id, (): Omit<TimeRow, 'id' | 'name' | 'player'> | null => {
				if (!doc) return null;
				const state = day === c.today ? member : pass(doc, rules, member, c.today, day, c);
				return {
					skipped,
					waiting: skipped ? null : waitingOn(doc, rules, state, day, c.rates),
					karma: balances(doc).karma,
					training: state.training,
					busy: state.busy
				};
			});
			return {
				id: row.id,
				name: row.name,
				player,
				...(known ?? {
					skipped: 'broken',
					waiting: null,
					karma: 0,
					training: member.training,
					busy: member.busy
				})
			};
		})
	};
}

const saveState = (tx: AppDb, characterId: string, s: State) =>
	tx
		.update(members)
		.set({
			settled: s.settled,
			owedPay: s.owedPay,
			lifestyles: s.lifestyles,
			training: s.training,
			busy: s.busy,
			raised: s.raised,
			awards: s.awards,
			addictions: s.addictions,
			recovery: s.recovery,
			revision: sql`${members.revision} + 1`
		})
		.where(eq(members.characterId, characterId));

/** Move the campaign on from one day to a later one. Costs then wait to be confirmed. */
export async function passTime(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	id: string,
	opts: {
		/** The day it was when the GM looked at the costs. */
		from: string;
		to: string;
		/** Characters that get no pay and owe nothing for this time. */
		leaveOut?: string[];
	}
) {
	const c = await managed(db, viewer, id);
	if (!isDate(opts.to) || opts.to <= opts.from) throw new CampaignError('Pick a later date.');
	const list = await membersOf(db, storage, id);
	await db.transaction(async (tx) => {
		const [now] = await tx
			.select({ today: campaigns.today })
			.from(campaigns)
			.where(eq(campaigns.id, id))
			.for('update');
		if (now?.today !== opts.from)
			throw new CampaignError('The date has changed since. Look at the costs again.', 409);
		await tx.update(campaigns).set({ today: opts.to }).where(eq(campaigns.id, id));
		for (const { row, skipped, doc, rules } of list) {
			if (skipped || !doc) continue;
			const [member] = await tx
				.select()
				.from(members)
				.where(and(eq(members.characterId, row.id), eq(members.campaignId, id)))
				.for('update');
			if (!member) continue;
			const leftOut = !!opts.leaveOut?.includes(row.id);
			const state = unlessBroken(row.id, () =>
				pass(doc, rules, member, opts.from, opts.to, c, leftOut)
			);
			if (state) await saveState(tx, row.id, state);
		}
	});
}

/**
 * Move to a later day at once when nobody has anything new to pay, be paid or learn. Otherwise
 * nothing is changed, and the day is returned for the GM to look at the costs first.
 */
async function moveOn(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	id: string,
	to: string
): Promise<string | undefined> {
	const now = await campaignTime(db, storage, viewer, id);
	const then = await campaignTime(db, storage, viewer, id, to);
	const stamps = (t: CampaignTime) =>
		t.characters.map((x) => x.id + (x.waiting?.stamp ?? '')).join(' ');
	if (stamps(now) !== stamps(then)) return to;
	await passTime(db, storage, viewer, id, { from: now.today, to });
}

/** Move the campaign on by a day, week or month, or say which day has costs to look at first. */
export async function advance(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	id: string,
	unit: string
): Promise<string | undefined> {
	if (!UNITS.includes(unit as Unit)) throw new CampaignError('Pick how far to go.');
	for (let tries = 3; ; tries--) {
		const to = later((await managed(db, viewer, id)).today, unit as Unit);
		if (!isDate(to)) throw new CampaignError('The calendar ends here.');
		try {
			return await moveOn(db, storage, viewer, id, to);
		} catch (e) {
			// Pressed twice quickly: both count.
			if (!(e instanceof CampaignError && e.status === 409) || tries <= 1) throw e;
		}
	}
}

const BEFORE_START =
	'That is before the campaign starts. Change its start date in the settings first.';

/**
 * Go back a day. As with any earlier day in goTo(), what happened stays: trained days, pay that
 * waits and what is on the characters. `settled` keeps it from counting twice when time moves on.
 */
export async function backOneDay(db: AppDb, viewer: Viewer, id: string) {
	await managed(db, viewer, id);
	const moved = await db
		.update(campaigns)
		.set({ today: sql`${campaigns.today} - 1` })
		.where(and(eq(campaigns.id, id), gt(campaigns.today, campaigns.startDate)))
		.returning({ id: campaigns.id });
	if (!moved.length) throw new CampaignError(BEFORE_START);
}

/**
 * Set the date without any time passing. Whatever the campaign counts for its characters moves by as
 * many days, so that as many are left of it. Events stay on their dates.
 */
export async function setDate(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	id: string,
	date: string
) {
	const c = await managed(db, viewer, id);
	if (!isDate(date)) throw new CampaignError('Pick a date.');
	if (date < c.startDate) throw new CampaignError(BEFORE_START);
	const known = new Map((await membersOf(db, storage, id)).map((m) => [m.row.id, m]));
	await db.transaction(async (tx) => {
		const [now] = await tx
			.select({ today: campaigns.today })
			.from(campaigns)
			.where(eq(campaigns.id, id))
			.for('update');
		if (!now || now.today === date) return;
		const from = now.today;
		const days = daysBetween(from, date);
		await tx.update(campaigns).set({ today: date }).where(eq(campaigns.id, id));
		const rows = await tx
			.select()
			.from(members)
			.where(and(eq(members.campaignId, id), eq(members.status, 'member')))
			.orderBy(asc(members.characterId))
			.for('update');
		for (const m of rows) {
			const found = known.get(m.characterId);
			const shift = (doc: Character | null) => shiftDues(doc, found!.rules, m, from, date);
			await saveState(tx, m.characterId, {
				...m,
				...((found && unlessBroken(m.characterId, () => shift(found.doc))) ?? shift(null)),
				busy: m.busy.map((d) => inside(addDays(d, days))),
				addictions: shiftAddictions(m.addictions, days),
				recovery: shiftRecovery(m.recovery, days)
			});
		}
	});
}

/** Go to a day in the campaign. To a later one time passes; an earlier one changes no more. */
export async function goTo(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	id: string,
	date: string
): Promise<string | undefined> {
	const c = await managed(db, viewer, id);
	if (!isDate(date)) throw new CampaignError('Pick a date.');
	if (date < c.startDate) throw new CampaignError(BEFORE_START);
	if (date > c.today) return moveOn(db, storage, viewer, id, date);
	await db.update(campaigns).set({ today: date }).where(eq(campaigns.id, id));
}

// ---------------------------------------------------------------- one character

export interface CharacterTime {
	campaign: { id: string; name: string };
	today: string;
	/** Changes with the date and with what waits (timeStamp). */
	stamp: string;
	/** Until when its lifestyles are paid (paidUntil in rules/dues.ts). */
	lifestyles: TimeState['lifestyles'];
	/** Null while it is in creation or without a ruleset. */
	waiting: Waiting | null;
	mode: TrainingMode;
	training: TrainingItem[];
	busy: string[];
	/** Whether the viewer is its player, who is asked to confirm what waits. */
	mine: boolean;
	/** Whether the viewer runs the campaign, and may say how long training takes. */
	manages: boolean;
}

async function memberOf(db: AppDb, characterId: string) {
	const [found] = await db
		.select({ member: members, campaign: campaigns })
		.from(members)
		.innerJoin(campaigns, eq(campaigns.id, members.campaignId))
		.where(and(eq(members.characterId, characterId), eq(members.status, 'member')));
	return found;
}

/** A character's time in its campaign, or null outside one. The caller checks who may see it. */
export async function characterTime(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	row: CharacterRow
): Promise<CharacterTime | null> {
	const found = await memberOf(db, row.id);
	if (!found) return null;
	const { member, campaign } = found;
	const waiting = outside(row)
		? null
		: waitingOn(
				parseCharacter(row.doc),
				await rulesFor(db, storage, row),
				member,
				campaign.today,
				ratesOf(campaign.pay)
			);
	return {
		campaign: { id: campaign.id, name: campaign.name },
		today: campaign.today,
		stamp: timeStamp(campaign.today, member.revision),
		lifestyles: member.lifestyles,
		waiting,
		mode: campaign.training as TrainingMode,
		training: member.training,
		busy: member.busy,
		mine: row.ownerId === viewer.id,
		manages: runs(viewer, campaign)
	};
}

/** The viewer's own characters in a campaign that have something to confirm. */
export async function waitingFor(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	campaignId: string
): Promise<{ id: string; name: string }[]> {
	const rows = await db
		.select({ row: characters })
		.from(members)
		.innerJoin(characters, eq(characters.id, members.characterId))
		.where(and(eq(members.campaignId, campaignId), eq(characters.ownerId, viewer.id)))
		.orderBy(asc(characters.name));
	const waiting: { id: string; name: string }[] = [];
	for (const { row } of rows)
		try {
			if ((await characterTime(db, storage, viewer, row))?.waiting?.asks)
				waiting.push({ id: row.id, name: row.name });
		} catch (e) {
			logBroken(row.id, e);
		}
	return waiting;
}

/**
 * Book what waits on a character: first its pay, then the lifestyles there is enough nuyen for, then
 * the trainings that have ended and that there is karma for. The rest keeps waiting. For whoever may edit the character: its player, the GM and admins.
 */
export async function settleDues(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	characterId: string,
	opts: {
		/** The stamp of what was shown, so that nothing else is booked. */
		stamp: string;
		/** Trainings to take although it puts the character's karma below zero. */
		take?: string[];
		quota?: number;
		/** Only while it is in this campaign. */
		campaignId?: string;
	}
) {
	const row = await getCharacter(db, viewer, characterId);
	if (!row) throw new CampaignError('Character not found.', 404);
	const found = await memberOf(db, characterId);
	if (!found || (opts.campaignId && found.campaign.id !== opts.campaignId))
		throw new CampaignError('That character is no longer in the campaign.');
	const { member, campaign } = found;
	const time = await characterTime(db, storage, viewer, row);
	const waiting = time?.waiting;
	if (!waiting || waiting.stamp !== opts.stamp)
		throw new CampaignError('That has changed since. Look at it again.', 409);
	const { dues, awards } = waiting;
	const doc = parseCharacter(row.doc);
	const rules = await rulesFor(db, storage, row);
	const { applied } = finishTraining(
		withAwards(doc, awards),
		rules,
		member.training,
		new Set(opts.take)
	);
	const learned = new Set(applied.map((t) => t.id));
	// The player has seen what there is no karma for, and is asked again once there is.
	const training = member.training
		.filter((t) => !learned.has(t.id))
		.map((t) => (isFinished(t) ? { ...t, delayed: true } : t));
	const save = async (tx: AppDb) => {
		const saved = await tx
			.update(members)
			.set({ owedPay: [], training, awards: [], revision: member.revision + 1 })
			.where(and(eq(members.characterId, characterId), eq(members.revision, member.revision)))
			.returning({ id: members.characterId });
		if (!saved.length) throw new CampaignError('That has changed since. Look at it again.', 409);
	};
	if (!awards.length && !canSettle(dues) && !applied.length) {
		if (waiting.finished.some(asksFor)) return save(db);
		throw new CampaignError(
			'There is not enough nuyen for any of it. The GM decides what happens.'
		);
	}
	const date = expenseDate(time.today)!;
	const paid = dues.lifestyles.filter((l) => l.affordable > 0);
	const costs = paid.reduce((n, l) => n + l.affordable * l.cost, 0);
	const commands: AnyCommand[] = paid.map((l) => ({
		type: 'payLifestyle',
		id: l.id,
		count: l.affordable
	}));
	if (dues.pay) {
		const { months, from, total } = dues.pay;
		const span = [...new Set([months[0], months.at(-1)!])].map(monthName).join(' to ');
		commands.unshift({
			type: 'addExpense',
			kind: 'Nuyen',
			amount: total,
			reason: `Pay for ${span}: ${from}`
		});
	}
	commands.unshift(...awards.flatMap(awardCommands));
	const parts = [
		...awards.map((a) => `${awardText(a)} for ${a.reason}`),
		...(dues.pay ? [`${nuyen(dues.pay.total)} of pay`] : []),
		...(paid.length ? [`${nuyen(costs)} for ${paid.map((l) => l.name).join(', ')}`] : []),
		...(applied.length ? [`trained ${applied.map((t) => t.name).join(', ')}`] : [])
	];
	commands.push(...applied.map((t) => t.command));
	await editCharacter(db, storage, viewer, characterId, {
		version: row.version,
		commands,
		quota: opts.quota,
		now: date,
		training: true,
		record: {
			kind: 'time',
			summary: `${campaign.name}, ${mediumDate(time.today)}: ${parts.join(', ')}.`
		},
		also: async (tx) => {
			await save(tx);
			await recordBooking(tx, characterId, row.version + 1, {
				pay: dues.pay?.months,
				training: applied,
				awards
			});
		}
	});
}

// ---------------------------------------------------------------- what the GM may change

/** Change what is kept about one character's time. */
async function change(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	campaignId: string,
	characterId: string,
	next: (
		doc: Character,
		rules: RulesIndex,
		state: State,
		c: { today: string; rates: PayRates }
	) => State
) {
	const c = await managed(db, viewer, campaignId);
	const [row] = await db.select().from(characters).where(eq(characters.id, characterId));
	await db.transaction(async (tx) => {
		const [member] = await tx
			.select()
			.from(members)
			.where(
				and(
					eq(members.characterId, characterId),
					eq(members.campaignId, campaignId),
					eq(members.status, 'member')
				)
			)
			.for('update');
		if (!row || !member || outside(row))
			throw new CampaignError('That character is no longer in the campaign.');
		const rules = await rulesFor(tx, storage, row);
		await saveState(tx, characterId, next(parseCharacter(row.doc), rules, member, c));
	});
}

/** Drop what waits on a character without booking it, for example because it was settled in play. */
export const waiveDues = (
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	campaignId: string,
	characterId: string
) =>
	change(db, storage, viewer, campaignId, characterId, (doc, rules, state, c) => ({
		...state,
		...dropDues(doc, state, duesOf(doc, rules, state, c.today, c.rates)),
		awards: []
	}));

/** Correct until when a character's lifestyle is paid: `date` is the first day that is not. */
export async function setPaidUntil(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	campaignId: string,
	input: { characterId: string; lifestyleId: string; date: string }
) {
	if (!isDate(input.date)) throw new CampaignError('Pick a date.');
	await change(db, storage, viewer, campaignId, input.characterId, (doc, _, state) => {
		const l = doc.lifestyles.find((x) => x.id === input.lifestyleId);
		if (!l) throw new CampaignError('That lifestyle is no longer on the character.');
		return { ...state, ...dueFrom(l, state, input.date) };
	});
}

/** Change what day jobs pay and fame multiplies it by, also for pay that still waits. */
export async function setPay(
	db: AppDb,
	viewer: Viewer,
	campaignId: string,
	field: (name: string) => string
) {
	await managed(db, viewer, campaignId);
	const read = (name: string, max: number) => {
		const n = Number(field(name).trim() || NaN);
		if (!Number.isFinite(n) || n < 0 || n > max)
			throw new CampaignError(`Enter numbers from 0 to ${formatNumber(max)}.`);
		return Math.round(n * 100) / 100;
	};
	const pay = {
		jobs: Object.fromEntries(JOBS.map((h) => [h, read(`job${h}`, 10_000_000)])),
		fame: Object.fromEntries(FAME.map((f) => [f, read(`fame${f}`, 1000)]))
	} as unknown as PayRates;
	await db.transaction(async (tx) => {
		await tx.update(campaigns).set({ pay }).where(eq(campaigns.id, campaignId));
		await tx
			.update(members)
			.set({ revision: sql`${members.revision} + 1` })
			.where(eq(members.campaignId, campaignId));
	});
}

// ---------------------------------------------------------------- training

/** Most things in training at a time, and most days one can take or be busy. */
const MAX_TRAINING = 30;
const MAX_TRAINING_DAYS = 3650;
const MAX_BUSY_DAYS = 366;
/** Most hits or rolls of a test that decides how long training takes. */
const MAX_RESULT = 50;

/** Change one character's training. For whoever may edit the character: its player, the GM, admins. */
async function changeTraining(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	characterId: string,
	next: (o: {
		doc: Character;
		rules: RulesIndex;
		training: TrainingItem[];
		raised: Raise[];
		mode: TrainingMode;
		manages: boolean;
	}) => { training: TrainingItem[]; raised?: Raise[] }
) {
	const row = await getCharacter(db, viewer, characterId);
	if (!row) throw new CampaignError('Character not found.', 404);
	const rules = await rulesFor(db, storage, row);
	await db.transaction(async (tx) => {
		const [found] = await tx
			.select({ member: members, campaign: campaigns })
			.from(members)
			.innerJoin(campaigns, eq(campaigns.id, members.campaignId))
			.where(and(eq(members.characterId, characterId), eq(members.status, 'member')))
			.for('update', { of: members });
		if (!found || outside(row))
			throw new CampaignError('Only a finished character in a campaign can train.');
		const { training, raised = found.member.raised } = next({
			doc: parseCharacter(row.doc),
			rules,
			training: found.member.training,
			raised: found.member.raised,
			mode: found.campaign.training as TrainingMode,
			manages: runs(viewer, found.campaign)
		});
		await tx
			.update(members)
			.set({ training, raised, revision: sql`${members.revision} + 1` })
			.where(eq(members.characterId, characterId));
	});
}

/** The refusal of the rules as one of the campaign's. */
function planned<T>(run: () => T): T {
	try {
		return run();
	} catch (e) {
		if (e instanceof CommandError) throw new CampaignError(e.message);
		throw e;
	}
}

export interface TrainingQuote extends TrainingPlan {
	/** Karma the character has, and how much of it other training has already set aside. */
	balance: number;
	setAside: number;
	/** The test that decides the time, when there is one. */
	test: TrainingTest | null;
	/** Whether an instructor would make it faster. */
	teachable: boolean;
	/** Why this downtime cannot raise it further. The GM may still. */
	limit: string | null;
}

/** What training for an advancement would take, without starting it. */
export async function quoteTraining(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	characterId: string,
	command: unknown,
	instructor = false
): Promise<TrainingQuote> {
	const row = await getCharacter(db, viewer, characterId);
	if (!row) throw new CampaignError('Character not found.', 404);
	const { training = [], raised = [] } = (await memberOf(db, characterId))?.member ?? {};
	const rules = await rulesFor(db, storage, row);
	const doc = parseCharacter(row.doc);
	const cmd = planned(() => trainingCommand(command));
	const plan = planned(() => planTraining(doc, rules, training, cmd, instructor));
	return {
		...plan,
		balance: balances(doc).karma,
		setAside: karmaSetAside(training),
		test: testOf({ command: cmd, name: plan.name }),
		teachable: isTeachable(cmd),
		limit: pastLimit(raised, cmd)
	};
}

/** Start training for an advancement. The karma need not be there yet. */
export const startTraining = (
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	characterId: string,
	command: unknown,
	instructor = false
) =>
	changeTraining(db, storage, viewer, characterId, (now) => {
		const { doc, rules, training, raised, mode, manages } = now;
		if (mode === 'off') throw new CampaignError('Training takes no time in this campaign.');
		if (training.length >= MAX_TRAINING)
			throw new CampaignError(`A character can have ${MAX_TRAINING} things in training.`);
		const cmd = planned(() => trainingCommand(command));
		const plan = planned(() => planTraining(doc, rules, training, cmd, instructor));
		const limit = pastLimit(raised, cmd);
		if (limit && !manages) throw new CampaignError(limit);
		const id = randomUUID();
		return {
			training: [
				...training,
				{ id, command: cmd, ...plan, done: 0, paused: false, delayed: false }
			],
			raised: [...raised, ...raiseOf(id, cmd)]
		};
	});

/**
 * Pause, resume, put first or cancel a training, enter the result of the test that decides its time,
 * or as the GM say how many days it takes.
 */
export const updateTraining = (
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	characterId: string,
	input: { id: string; op: string; days?: string; result?: string }
) =>
	changeTraining(db, storage, viewer, characterId, ({ doc, training, raised, manages }) => {
		const item = training.find((t) => t.id === input.id);
		if (!item) throw new CampaignError('That is no longer in training.', 409);
		const rest = training.filter((t) => t !== item);
		const set = (change: Partial<TrainingItem>) => ({
			training: training.map((t) => (t === item ? { ...t, ...change } : t))
		});
		switch (input.op) {
			case 'pause':
			case 'resume':
				return set({ paused: input.op === 'pause' });
			case 'first':
				return { training: [item, ...rest] };
			case 'cancel':
				return { training: rest, raised: raised.filter((r) => r.id !== item.id) };
			case 'test': {
				const test = testOf(item);
				if (!test) throw new CampaignError('No test decides how long that takes.');
				if (item.days !== null && !manages)
					throw new CampaignError('The time is set already. Only the GM can change it.');
				const result = Number(input.result?.trim() || NaN);
				if (!Number.isInteger(result) || result < 1 || result > MAX_RESULT)
					throw new CampaignError(`Enter a whole number from 1 to ${MAX_RESULT}.`);
				return set({ days: testedDays(doc, test, result) });
			}
			case 'days': {
				if (!manages) throw new CampaignError('The GM says how long training takes.');
				const days = Number(input.days?.trim() || NaN);
				if (!Number.isInteger(days) || days < 0 || days > MAX_TRAINING_DAYS)
					throw new CampaignError(`Enter whole days from 0 to ${MAX_TRAINING_DAYS}.`);
				return set({ days });
			}
			default:
				throw new CampaignError('Unknown change.');
		}
	});

/** A new downtime begins for everyone: what they raised before no longer counts towards the limits. */
export async function startDowntime(db: AppDb, viewer: Viewer, campaignId: string) {
	await managed(db, viewer, campaignId);
	await db
		.update(members)
		.set({ raised: [], revision: sql`${members.revision} + 1` })
		.where(and(eq(members.campaignId, campaignId), eq(members.status, 'member')));
}

/** Set days without training for one character, or everyone; or take them back. */
export async function setBusy(
	db: AppDb,
	viewer: Viewer,
	campaignId: string,
	input: { characterId: string; from: string; to: string; busy: boolean }
) {
	const c = await managed(db, viewer, campaignId);
	const to = input.to || input.from;
	if (!isDate(input.from) || !isDate(to) || to < input.from)
		throw new CampaignError('Pick the first and the last day.');
	if (daysBetween(input.from, to) >= MAX_BUSY_DAYS)
		throw new CampaignError(`Pick ${MAX_BUSY_DAYS} days at most.`);
	if (input.busy && to <= c.today) throw new CampaignError('Those days have already passed.');
	const days = Array.from({ length: daysBetween(input.from, to) + 1 }, (_, i) =>
		addDays(input.from, i)
	).filter((d) => d > c.today);
	await db.transaction(async (tx) => {
		const rows = await tx
			.select()
			.from(members)
			.where(
				and(
					eq(members.campaignId, campaignId),
					eq(members.status, 'member'),
					input.characterId ? eq(members.characterId, input.characterId) : undefined
				)
			)
			.orderBy(asc(members.characterId))
			.for('update');
		if (!rows.length) throw new CampaignError('That character is no longer in the campaign.');
		for (const m of rows) {
			const others = m.busy.filter((d) => !days.includes(d));
			await saveState(tx, m.characterId, {
				...m,
				busy: input.busy ? [...others, ...days].sort() : others
			});
		}
	});
}
