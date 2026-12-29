// SPDX-License-Identifier: GPL-3.0-or-later
// The calendar of a campaign: the day it is in the game, its events, and the GM's notes about the
// campaign in general, which have no date. Players see the date and what the GM shares.
import { randomUUID } from 'node:crypto';
import {
	and,
	asc,
	count,
	eq,
	gt,
	gte,
	isNotNull,
	isNull,
	lte,
	max,
	sql,
	type SQL
} from 'drizzle-orm';
import {
	isDate,
	isMonth,
	isTime,
	monthOf,
	monthWeeks,
	type EventTime
} from '#lib/campaign-dates.ts';
import { campaignFor, managedCampaign } from './campaign-access.ts';
import { CampaignError } from './campaigns.ts';
import type { Viewer } from './characters.ts';
import * as schema from './db/schema.ts';
import { seesHidden } from './spoilers.ts';
import type { AppDb } from './users.ts';

const { campaignNotes: entries } = schema;

export const MAX_NOTE_TITLE = 120;
export const MAX_NOTE_BODY = 5000;
/** Most events and notes in one campaign, so an account cannot fill the database with them. */
export const MAX_NOTES = 1000;
/** Events listed as coming up. */
const UPCOMING = 6;

interface Entry {
	id: string;
	title: string;
	body: string;
	/** Whether the players see it. */
	shared: boolean;
}
export type CampaignEvent = Entry & EventTime;
/** A note about the campaign in general. */
export type CampaignNote = Entry & { date: null; endDate: null; time: null };

export interface CampaignCalendar {
	id: string;
	name: string;
	manages: boolean;
	start: string;
	/** The day it is in the campaign. */
	today: string;
	/** The month shown, as YYYY-MM. */
	month: string;
	/** Events on the days that the month's weeks cover, earliest first. */
	events: CampaignEvent[];
	notes: CampaignNote[];
	/** The next events that start after today. */
	upcoming: CampaignEvent[];
	/** Whether private events and notes are left out, for an admin who has not asked for spoilers. */
	spoilerFree: boolean;
	stamp: string;
}

const shown = {
	id: entries.id,
	date: entries.date,
	endDate: entries.endDate,
	time: entries.time,
	title: entries.title,
	body: entries.body,
	shared: entries.shared
};

/** Who may open the calendar: the GM, admins, and players with a character in the campaign. */
async function open(db: AppDb, viewer: Viewer, id: string) {
	const c = await campaignFor(db, viewer, id);
	if (!c || !(c.manages || c.plays)) return undefined;
	return { ...c, all: await seesHidden(db, viewer, c) };
}

/** The campaign's events and notes that the viewer may read. */
const readable = (c: { id: string; all: boolean }) =>
	and(eq(entries.campaignId, c.id), c.all ? undefined : eq(entries.shared, true));

async function stampOf(db: AppDb, c: NonNullable<Awaited<ReturnType<typeof open>>>) {
	const [n] = await db
		.select({ count: count(), last: max(sql<string>`${entries.updatedAt}::text`) })
		.from(entries)
		.where(readable(c));
	return [c.name, c.startDate, c.today, n.count, n.last].join('|');
}

/** Changes whenever the calendar does for this viewer. Undefined for those who may not open it. */
export async function calendarStamp(db: AppDb, viewer: Viewer, id: string) {
	const c = await open(db, viewer, id);
	return c && (await stampOf(db, c));
}

/** The calendar at a month, by default the one it is in the campaign. */
export async function campaignCalendar(
	db: AppDb,
	viewer: Viewer,
	id: string,
	month?: string | null
): Promise<CampaignCalendar | undefined> {
	const c = await open(db, viewer, id);
	if (!c) return undefined;
	const at = month && isMonth(month) ? month : monthOf(c.today);
	const days = monthWeeks(at).flat();
	// Read first: if an event changes meanwhile, the older stamp makes the page look again.
	const stamp = await stampOf(db, c);
	const inOrder = [
		asc(entries.date),
		sql`${entries.time} asc nulls first`,
		asc(entries.createdAt),
		asc(entries.id)
	];
	const eventsWhere = (...conditions: (SQL | undefined)[]) =>
		db
			.select({ ...shown, date: sql<string>`${entries.date}` })
			.from(entries)
			.where(and(readable(c), isNotNull(entries.date), ...conditions))
			.orderBy(...inOrder);
	const [events, notes, upcoming] = await Promise.all([
		eventsWhere(
			lte(entries.date, days.at(-1)!),
			gte(sql`coalesce(${entries.endDate}, ${entries.date})`, days[0])
		),
		db
			.select({ ...shown, date: sql<null>`null`, endDate: sql<null>`null`, time: sql<null>`null` })
			.from(entries)
			.where(and(readable(c), isNull(entries.date)))
			.orderBy(asc(entries.createdAt)),
		eventsWhere(gt(entries.date, c.today)).limit(UPCOMING)
	]);
	return {
		id: c.id,
		name: c.name,
		manages: c.manages,
		start: c.startDate,
		today: c.today,
		month: at,
		events,
		notes,
		upcoming,
		spoilerFree: c.manages && !c.all,
		stamp
	};
}

export interface EntryInput {
	/** The event or note to change; empty for a new one. */
	id: string;
	title: string;
	body: string;
	shared: boolean;
	/** The days as YYYY-MM-DD and the time as HH:MM. All may be empty, but an event needs a date. */
	date: string;
	endDate: string;
	time: string;
}

/** When an event is, or nothing for a note about the campaign in general. */
function checkedTime(kind: 'event' | 'note', { date, endDate, time }: EntryInput) {
	if (!date && kind === 'note') return { date: null, endDate: null, time: null };
	if (!isDate(date)) throw new CampaignError('Pick a date.');
	if (endDate && !isDate(endDate))
		throw new CampaignError('Pick a last day, or leave it empty for one day.');
	if (endDate && endDate < date) throw new CampaignError('The last day is before the first.');
	if (time && !isTime(time)) throw new CampaignError('Pick a time, or leave it empty.');
	return { date, endDate: endDate && endDate !== date ? endDate : null, time: time || null };
}

/** Save an event, or a note about the campaign; giving a note a date makes it an event. */
export async function saveEntry(
	db: AppDb,
	viewer: Viewer,
	campaignId: string,
	kind: 'event' | 'note',
	input: EntryInput
) {
	await managedCampaign(db, viewer, campaignId);
	const title = input.title.trim().replace(/\s+/g, ' ');
	const body = input.body.trim();
	if (!title) throw new CampaignError(`Give the ${kind} a title.`);
	if (title.length > MAX_NOTE_TITLE)
		throw new CampaignError(`A title can have ${MAX_NOTE_TITLE} characters at most.`);
	if (body.length > MAX_NOTE_BODY)
		throw new CampaignError(`The text can have ${MAX_NOTE_BODY} characters at most.`);
	const values = { title, body, shared: input.shared, ...checkedTime(kind, input) };
	if (input.id) {
		const changed = await db
			.update(entries)
			.set({ ...values, updatedAt: sql`clock_timestamp()` })
			.where(and(eq(entries.id, input.id), eq(entries.campaignId, campaignId)))
			.returning({ id: entries.id });
		if (!changed.length) throw new CampaignError(`That ${kind} was deleted.`, 409);
		return;
	}
	const [{ n }] = await db
		.select({ n: count() })
		.from(entries)
		.where(eq(entries.campaignId, campaignId));
	if (n >= MAX_NOTES)
		throw new CampaignError(
			`A campaign can have ${MAX_NOTES} events and notes. Delete some first.`
		);
	await db.insert(entries).values({ id: randomUUID(), campaignId, ...values });
}

export async function deleteEntry(db: AppDb, viewer: Viewer, campaignId: string, id: string) {
	await managedCampaign(db, viewer, campaignId);
	await db.delete(entries).where(and(eq(entries.id, id), eq(entries.campaignId, campaignId)));
}
