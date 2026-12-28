// SPDX-License-Identifier: GPL-3.0-or-later
// The calendar of a campaign: the day it is in the game, and the GM's notes, on a day or without
// one. Players see the date and the notes that the GM shares.
import { randomUUID } from 'node:crypto';
import { and, asc, between, count, eq, gt, isNull, max, sql } from 'drizzle-orm';
import { isDate, isMonth, monthOf, monthWeeks } from '#lib/campaign-dates.ts';
import { campaignFor } from './campaign-access.ts';
import { CampaignError } from './campaigns.ts';
import type { Viewer } from './characters.ts';
import * as schema from './db/schema.ts';
import { seesHidden } from './spoilers.ts';
import type { AppDb } from './users.ts';

const { campaignNotes: notes } = schema;

export const MAX_NOTE_TITLE = 120;
export const MAX_NOTE_BODY = 5000;
/** Most notes in one campaign, so an account cannot fill the database with them. */
export const MAX_NOTES = 1000;
/** Notes listed as coming up. */
const UPCOMING = 6;

export interface CampaignNote {
	id: string;
	/** The day it is about, as YYYY-MM-DD; null for one about the campaign in general. */
	date: string | null;
	title: string;
	body: string;
	/** Whether the players see it. */
	shared: boolean;
}

export interface CampaignCalendar {
	id: string;
	name: string;
	manages: boolean;
	start: string;
	/** The day it is in the campaign. */
	today: string;
	/** The month shown, as YYYY-MM. */
	month: string;
	/** Notes on the days that the month's weeks cover, earliest first. */
	dated: CampaignNote[];
	undated: CampaignNote[];
	/** The next notes after today. */
	upcoming: CampaignNote[];
	/** Whether private notes are left out, for an admin who has not asked for spoilers. */
	spoilerFree: boolean;
	stamp: string;
}

const shown = {
	id: notes.id,
	date: notes.date,
	title: notes.title,
	body: notes.body,
	shared: notes.shared
};

/** Who may open the calendar: the GM, admins, and players with a character in the campaign. */
async function open(db: AppDb, viewer: Viewer, id: string) {
	const c = await campaignFor(db, viewer, id);
	if (!c || !(c.manages || c.plays)) return undefined;
	return { ...c, all: await seesHidden(db, viewer, c) };
}

/** The campaign's notes that the viewer may read. */
const readable = (c: { id: string; all: boolean }) =>
	and(eq(notes.campaignId, c.id), c.all ? undefined : eq(notes.shared, true));

async function stampOf(db: AppDb, c: NonNullable<Awaited<ReturnType<typeof open>>>) {
	const [n] = await db
		.select({ count: count(), last: max(sql<string>`${notes.updatedAt}::text`) })
		.from(notes)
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
	// Read first: if a note changes meanwhile, the older stamp makes the page look again.
	const stamp = await stampOf(db, c);
	const [dated, undated, upcoming] = await Promise.all([
		db
			.select(shown)
			.from(notes)
			.where(and(readable(c), between(notes.date, days[0], days.at(-1)!)))
			.orderBy(asc(notes.date), asc(notes.createdAt)),
		db
			.select(shown)
			.from(notes)
			.where(and(readable(c), isNull(notes.date)))
			.orderBy(asc(notes.createdAt)),
		db
			.select(shown)
			.from(notes)
			.where(and(readable(c), gt(notes.date, c.today)))
			.orderBy(asc(notes.date), asc(notes.createdAt))
			.limit(UPCOMING)
	]);
	return {
		id: c.id,
		name: c.name,
		manages: c.manages,
		start: c.startDate,
		today: c.today,
		month: at,
		dated,
		undated,
		upcoming,
		spoilerFree: c.manages && !c.all,
		stamp
	};
}

/** The campaign, if the viewer runs it or is an admin; otherwise as if it did not exist. */
async function managed(db: AppDb, viewer: Viewer, id: string) {
	const c = await campaignFor(db, viewer, id);
	if (!c?.manages) throw new CampaignError('Campaign not found.', 404);
	return c;
}

export interface NoteInput {
	/** The note to change; empty for a new one. */
	id: string;
	/** Empty for a note without a day. */
	date: string;
	title: string;
	body: string;
	shared: boolean;
}

export async function saveNote(db: AppDb, viewer: Viewer, campaignId: string, input: NoteInput) {
	await managed(db, viewer, campaignId);
	const title = input.title.trim().replace(/\s+/g, ' ');
	const body = input.body.trim();
	if (!title) throw new CampaignError('Give the note a title.');
	if (title.length > MAX_NOTE_TITLE)
		throw new CampaignError(`A title can have ${MAX_NOTE_TITLE} characters at most.`);
	if (body.length > MAX_NOTE_BODY)
		throw new CampaignError(`A note can have ${MAX_NOTE_BODY} characters at most.`);
	if (input.date && !isDate(input.date)) throw new CampaignError('Pick a date, or leave it empty.');
	const values = { title, body, date: input.date || null, shared: input.shared };
	if (input.id) {
		const changed = await db
			.update(notes)
			.set({ ...values, updatedAt: sql`clock_timestamp()` })
			.where(and(eq(notes.id, input.id), eq(notes.campaignId, campaignId)))
			.returning({ id: notes.id });
		if (!changed.length) throw new CampaignError('That note was deleted.', 409);
		return;
	}
	const [{ n }] = await db
		.select({ n: count() })
		.from(notes)
		.where(eq(notes.campaignId, campaignId));
	if (n >= MAX_NOTES)
		throw new CampaignError(`A campaign can have ${MAX_NOTES} notes. Delete some first.`);
	await db.insert(notes).values({ id: randomUUID(), campaignId, ...values });
}

export async function deleteNote(db: AppDb, viewer: Viewer, campaignId: string, id: string) {
	await managed(db, viewer, campaignId);
	await db.delete(notes).where(and(eq(notes.id, id), eq(notes.campaignId, campaignId)));
}
