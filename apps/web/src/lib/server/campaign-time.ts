// SPDX-License-Identifier: GPL-3.0-or-later
// Passing time in a campaign: day-job pay and lifestyle costs. When the GM moves the date on, what
// falls due waits on each character until its player confirms it or the GM books it for them. The
// sums are in rules/dues.ts; nothing of them is stored on the character until they are booked.
import { and, asc, eq, sql } from 'drizzle-orm';
import { expenseDate, parseCharacter, type AnyCommand, type Character } from '@chummer/engine';
import type { RulesIndex } from '@chummer/data';
import {
	isDate,
	later,
	mediumDate,
	monthName,
	timeStamp,
	UNITS,
	type Unit
} from '#lib/campaign-dates.ts';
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
	type Dues,
	type PayRates,
	type TimeState
} from '#lib/rules/dues.ts';
import { campaignFor } from './campaign-access.ts';
import { CampaignError } from './campaigns.ts';
import { getCharacter, type CharacterRow, type Viewer } from './characters.ts';
import * as schema from './db/schema.ts';
import { editCharacter } from './edit.ts';
import type { PackStorage } from './rules/storage.ts';
import { rulesFor } from './sheets.ts';
import type { AppDb } from './users.ts';

const { campaigns, campaignCharacters: members, characters } = schema;
type Member = typeof members.$inferSelect;

export const ratesOf = (pay: unknown): PayRates => (pay as PayRates | null) ?? DEFAULT_PAY;

/** The campaign, if the viewer runs it or is an admin; otherwise as if it did not exist. */
async function managed(db: AppDb, viewer: Viewer, id: string) {
	const c = await campaignFor(db, viewer, id);
	if (!c?.manages) throw new CampaignError('Campaign not found.', 404);
	return { ...c, rates: ratesOf(c.pay) };
}

/** Why time does nothing for a character, if so. */
const outside = (row: Pick<CharacterRow, 'career' | 'rulesetId'>) =>
	!row.career ? 'creation' : !row.rulesetId ? 'ruleset' : null;

/** The characters in a campaign, with what is needed to count their time. */
async function membersOf(db: AppDb, storage: PackStorage, campaignId: string) {
	const rows = await db
		.select({ member: members, row: characters, player: schema.user.username })
		.from(members)
		.innerJoin(characters, eq(characters.id, members.characterId))
		.leftJoin(schema.user, eq(schema.user.id, characters.ownerId))
		.where(and(eq(members.campaignId, campaignId), eq(members.status, 'member')))
		.orderBy(asc(characters.name), asc(characters.id));
	const list: {
		member: Member;
		row: CharacterRow;
		player: string | null;
		skipped: ReturnType<typeof outside>;
		doc: Character;
		rules: RulesIndex;
	}[] = [];
	for (const r of rows)
		list.push({
			...r,
			skipped: outside(r.row),
			doc: parseCharacter(r.row.doc),
			rules: await rulesFor(db, storage, r.row)
		});
	return list;
}

export interface TimeRow {
	id: string;
	name: string;
	player: string | null;
	/** Time does nothing for a character in creation, or one whose ruleset was deleted. */
	skipped: 'creation' | 'ruleset' | null;
	/** Null when skipped. */
	dues: Dues | null;
	stamp: string;
}

export interface CampaignTime {
	id: string;
	name: string;
	today: string;
	rates: PayRates;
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
		to: day,
		characters: list.map(({ member, row, player, skipped, doc, rules }) => {
			const state = day === c.today ? member : countTime(doc, rules, member, c.today, day, c.rates);
			const dues = skipped ? null : duesOf(doc, rules, state, day, c.rates);
			return {
				id: row.id,
				name: row.name,
				player,
				skipped,
				dues,
				stamp: dues ? duesStamp(dues) : ''
			};
		})
	};
}

const saveState = (tx: AppDb, characterId: string, s: TimeState) =>
	tx
		.update(members)
		.set({
			settled: s.settled,
			owedPay: s.owedPay,
			lifestyles: s.lifestyles,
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
			if (skipped) continue;
			const [member] = await tx
				.select()
				.from(members)
				.where(and(eq(members.characterId, row.id), eq(members.campaignId, id)))
				.for('update');
			if (!member) continue;
			const out = opts.leaveOut?.includes(row.id);
			await saveState(tx, row.id, countTime(doc, rules, member, opts.from, opts.to, c.rates, out));
		}
	});
}

/**
 * Move to a later day at once when nobody has anything new to pay or be paid for it. Otherwise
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
	const stamps = (t: CampaignTime) => t.characters.map((x) => x.id + x.stamp).join(' ');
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

/** Set the day it is in the campaign. A later one is time passing; an earlier one changes no more. */
export async function setToday(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	id: string,
	date: string
): Promise<string | undefined> {
	const c = await managed(db, viewer, id);
	if (!isDate(date)) throw new CampaignError('Pick a date.');
	if (date < c.startDate)
		throw new CampaignError('That is before the campaign starts. Change its start date first.');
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
	/** What waits for its player to confirm, if anything. */
	dues: Dues | null;
	duesStamp: string;
}

async function memberOf(db: AppDb, characterId: string) {
	const [found] = await db
		.select({ member: members, campaign: campaigns })
		.from(members)
		.innerJoin(campaigns, eq(campaigns.id, members.campaignId))
		.where(and(eq(members.characterId, characterId), eq(members.status, 'member')));
	return found;
}

/** A character's time in its campaign, or null outside one. The caller checks who is asking. */
export async function characterTime(
	db: AppDb,
	storage: PackStorage,
	row: CharacterRow
): Promise<CharacterTime | null> {
	const found = await memberOf(db, row.id);
	if (!found) return null;
	const { member, campaign } = found;
	const dues = outside(row)
		? null
		: duesOf(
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
		dues: dues && anyDue(dues) ? dues : null,
		duesStamp: dues ? duesStamp(dues) : ''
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
		if ((await characterTime(db, storage, row))?.dues) waiting.push({ id: row.id, name: row.name });
	return waiting;
}

const yen = (n: number) => `${n.toLocaleString('en-US')}¥`;

/**
 * Book what waits on a character: first its pay, then the lifestyles there is enough nuyen for. The
 * rest keeps waiting. For whoever may edit the character: its player, the GM and admins.
 */
export async function settleDues(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	characterId: string,
	opts: {
		/** duesStamp of what was shown, so that nothing else is booked. */
		stamp: string;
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
	const time = await characterTime(db, storage, row);
	const dues = time?.dues;
	if (!dues || time.duesStamp !== opts.stamp)
		throw new CampaignError('That has changed since. Look at it again.', 409);
	if (!canSettle(dues))
		throw new CampaignError(
			'There is not enough nuyen for any of it. The GM decides what happens.'
		);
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
	const parts = [
		...(dues.pay ? [`${yen(dues.pay.total)} of pay`] : []),
		...(paid.length ? [`${yen(costs)} for ${paid.map((l) => l.name).join(', ')}`] : [])
	];
	await editCharacter(db, storage, viewer, characterId, {
		version: row.version,
		commands,
		quota: opts.quota,
		now: date,
		record: {
			kind: 'time',
			summary: `${campaign.name}, ${mediumDate(time.today)}: ${parts.join(', ')}.`
		},
		also: async (tx) => {
			const saved = await tx
				.update(members)
				.set({ owedPay: [], revision: member.revision + 1 })
				.where(and(eq(members.characterId, characterId), eq(members.revision, member.revision)))
				.returning({ id: members.characterId });
			if (!saved.length) throw new CampaignError('That has changed since. Look at it again.', 409);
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
		state: TimeState,
		c: { today: string; rates: PayRates }
	) => TimeState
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
	change(db, storage, viewer, campaignId, characterId, (doc, rules, state, c) =>
		dropDues(doc, state, duesOf(doc, rules, state, c.today, c.rates))
	);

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
		return dueFrom(l, state, input.date);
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
			throw new CampaignError(`Enter numbers from 0 to ${max.toLocaleString('en-US')}.`);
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
