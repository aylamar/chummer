// SPDX-License-Identifier: GPL-3.0-or-later
// The calendar of a campaign: the day it is in the game, the events that the GM and players make, the
// GM's notes about the campaign in general, which have no date, and what the characters train.
// Events and notes are private to whoever made them until they share them; the GM does not see the
// private ones of players either. Pay, lifestyle costs, addictions, healing and Insomnia show to
// the character's player and the GM. NPCs do not train, so nothing here tells of them.
import { createHash, randomUUID } from 'node:crypto';
import {
	and,
	asc,
	count,
	eq,
	gt,
	gte,
	inArray,
	isNotNull,
	isNull,
	lte,
	max,
	or,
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
import { addictionDays, type Ahead } from '#lib/rules/addictions.ts';
import { dueDays, type UpcomingDue } from '#lib/rules/dues.ts';
import { recoveryDays, type RecoveryAhead } from '#lib/rules/recovery.ts';
import { testOf, trainingEnds, type TrainingMode, type TrainingTest } from '#lib/rules/training.ts';
import { campaignFor } from './campaign-access.ts';
import { plannedSessions, type CampaignSession } from './campaign-sessions.ts';
import { aheadFor, type RollerNeeds } from './campaign-time.ts';
import { CampaignError } from './campaigns.ts';
import type { Viewer } from './characters.ts';
import * as schema from './db/schema.ts';
import type { PackStorage } from './rules/storage.ts';
import { seesHidden } from './spoilers.ts';
import { getSettings } from './user-settings.ts';
import type { Choices } from '#lib/settings.ts';
import type { AppDb } from './users.ts';

const { campaignNotes: entries, campaignCharacters: members, characters } = schema;

export const MAX_NOTE_TITLE = 120;
export const MAX_NOTE_BODY = 5000;
/** Most events and notes of the GM in one campaign, so an account cannot fill the database with them. */
export const MAX_NOTES = 1000;
/** Most events of one player in it. */
export const MAX_PLAYER_EVENTS = 200;
/** Events listed as coming up. */
const UPCOMING = 6;

export const SHARING = ['private', 'all', 'some'] as const;
/** Who sees an event besides whoever made it: nobody, everyone in the campaign, or those picked. */
export type Sharing = (typeof SHARING)[number];

/** Someone to share with: the GM, whose id is 'gm', or the player of a character. */
export interface Person {
	id: string;
	name: string;
}
const GM = 'gm';

/** Something that a character trains. */
export interface CalendarTraining {
	id: string;
	/** What it leads to, such as "Agility 5". */
	name: string;
	character: string;
	done: number;
	/** The test that decides how long it takes, if one does. */
	test: TrainingTest | null;
	/** Null until that test is made, or the GM says how long it takes. */
	days: number | null;
	paused: boolean;
	/** The day it will be done if nothing changes; null when it is over or stands still. */
	end: string | null;
}

/** What a character is paid or has to pay. */
export interface CalendarDue extends UpcomingDue {
	characterId: string;
	character: string;
	/** The days it falls due among those that the month's weeks cover. */
	days: string[];
}

/** A craving of a character, or the Addiction Test for a drug it takes. */
export type CalendarAddiction = Ahead & {
	characterId: string;
	character: string;
	/** Its days among those that the month's weeks cover. */
	days: string[];
};

/** What a character has to recover from. */
export type CalendarRecovery = RecoveryAhead & {
	roller: RollerNeeds;
	characterId: string;
	character: string;
	/** What to show on days that the month's weeks cover. */
	days: ReturnType<typeof recoveryDays>;
};

interface Entry {
	id: string;
	title: string;
	body: string;
	/** Who made it: "GM", or the names of the player's characters. */
	by: string;
	/** Whether the viewer may change it and pick who sees it: whoever made it, and for the GM's also admins. */
	mine: boolean;
	sharing: Sharing;
	/** For `mine`: the ids of the people it is shared with. */
	sharedWith: string[];
}
export type CampaignEvent = Entry & EventTime;
/** A note about the campaign in general. */
export type CampaignNote = Entry & { date: null; endDate: null; time: null };

export interface CampaignCalendar {
	id: string;
	name: string;
	manages: boolean;
	/** Whether what the viewer makes is the GM's: for the GM, and admins who do not play. */
	forGm: boolean;
	/** Who the viewer can share with. */
	people: Person[];
	start: string;
	/** The day it is in the campaign. */
	today: string;
	/** When the group meets next, in the real world. */
	sessions: CampaignSession[];
	/** The month shown, as YYYY-MM. */
	month: string;
	/** The first day of the viewer's weeks. */
	weekStart: Choices['weekStart'];
	/** Events on the days that the month's weeks cover, earliest first. */
	events: CampaignEvent[];
	notes: CampaignNote[];
	/** The next events that start after today. */
	upcoming: CampaignEvent[];
	/** What the characters train, those that are done first at the top. */
	training: CalendarTraining[];
	/** Pay and lifestyle costs: of everyone for the GM, and of a player's own characters for them. */
	dues: CalendarDue[];
	/** Cravings and Addiction Tests, seen by the same people. */
	addictions: CalendarAddiction[];
	/** Damage that heals and Insomnia, seen by the same people. */
	recovery: CalendarRecovery[];
	/** Whether the GM's private events and notes are left out, for an admin who has not asked for spoilers. */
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
	ownerId: entries.ownerId,
	shared: entries.shared,
	sharedWith: entries.sharedWith
};

/** Who may open the calendar: the GM, admins, and players with a character in the campaign. */
async function open(db: AppDb, viewer: Viewer, id: string) {
	const c = await campaignFor(db, viewer, id);
	if (!c || !(c.manages || c.plays)) return undefined;
	const party = await db
		.select({
			id: characters.id,
			name: characters.name,
			ownerId: characters.ownerId,
			player: schema.user.username,
			/** Training stands still for a character that lost its ruleset. */
			stuck: sql<boolean>`not ${characters.career} or ${characters.rulesetId} is null`,
			training: members.training,
			busy: members.busy,
			settled: members.settled,
			version: characters.version,
			revision: members.revision,
			rulesetId: characters.rulesetId
		})
		.from(members)
		.innerJoin(characters, eq(characters.id, members.characterId))
		.leftJoin(schema.user, eq(schema.user.id, characters.ownerId))
		.where(and(eq(members.campaignId, id), eq(members.status, 'member')))
		.orderBy(asc(characters.name), asc(characters.id));
	const sessions = await plannedSessions(db, id);
	return { ...c, viewer, party, sessions, all: await seesHidden(db, viewer, c) };
}
type Open = NonNullable<Awaited<ReturnType<typeof open>>>;

const isGm = (c: Open) => c.gmId === c.viewer.id;
/** Whether what the viewer makes is the GM's: an admin who does not play helps the GM. */
const forGm = (c: Open) => isGm(c) || !c.plays;

/** Whoever the viewer can share with: the GM and the other players. */
const peopleOf = (c: Open): Person[] => [
	...(forGm(c) ? [] : [{ id: GM, name: 'GM' }]),
	...c.party
		.filter((m) => m.ownerId !== c.viewer.id)
		// As on the campaign's page, only its GM and admins see who plays whom.
		.map((m) => ({ id: m.id, name: c.manages && m.player ? `${m.name} (${m.player})` : m.name }))
];

function trainingOf(c: Open): CalendarTraining[] {
	const list = c.party.flatMap((m) => {
		// After the date was set back, the days that were counted before do not count again.
		const from = m.settled && m.settled > c.today ? m.settled : c.today;
		const ends = trainingEnds(m, from, c.training as TrainingMode);
		return m.training.map(({ id, name, done, days, paused, command }) => ({
			test: testOf({ command, name }),
			id,
			name,
			character: m.name,
			done,
			days,
			paused,
			end: (!m.stuck && ends.get(id)) || null
		}));
	});
	const at = (t: CalendarTraining) => t.end ?? '9';
	return list.sort((a, b) => (at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0));
}

/** Changes when the dues, addictions and recovery that the viewer sees may, without working them out. */
const duesKey = (c: Open) => {
	const seen = c.party.filter((m) => isGm(c) || m.ownerId === c.viewer.id);
	return seen.length ? [c.pay, seen.map((m) => [m.id, m.version, m.revision, m.rulesetId])] : [];
};

/** The campaign's events and notes that the viewer may read. */
function readable(c: Open) {
	const me = c.viewer.id;
	const mine = [
		...(isGm(c) ? [GM] : []),
		...c.party.flatMap((m) => (m.ownerId === me ? m.id : []))
	];
	const present = [c.gmId, ...c.party.flatMap((m) => m.ownerId ?? [])];
	return and(
		eq(entries.campaignId, c.id),
		or(
			eq(entries.ownerId, me),
			and(
				inArray(entries.ownerId, present),
				or(
					eq(entries.shared, true),
					...mine.map((id) => sql`${entries.sharedWith} @> ${JSON.stringify([id])}::jsonb`)
				)
			),
			// An admin who asked for spoilers sees what the GM hides, not what players do.
			c.all ? eq(entries.ownerId, c.gmId) : undefined
		)
	);
}

/** Whether the viewer may change an entry that they can read. Admins may change what is the GM's. */
const changes = (c: Open, ownerId: string) =>
	ownerId === c.viewer.id || (c.manages && ownerId === c.gmId);

/** An entry as the viewer sees it. */
function view<T extends Pick<typeof entries.$inferSelect, 'ownerId' | 'shared' | 'sharedWith'>>(
	c: Open,
	{ ownerId, shared, sharedWith, ...rest }: T
) {
	const mine = changes(c, ownerId);
	const sharing: Sharing = shared ? 'all' : sharedWith.length ? 'some' : 'private';
	const names = c.party.filter((m) => m.ownerId === ownerId).map((m) => m.name);
	return {
		...rest,
		by: ownerId === c.gmId ? 'GM' : names.join(', '),
		mine,
		sharing,
		sharedWith: mine ? sharedWith : []
	};
}

async function stampOf(db: AppDb, c: Open) {
	const [n] = await db
		.select({ count: count(), last: max(sql<string>`${entries.updatedAt}::text`) })
		.from(entries)
		.where(readable(c));
	const others = createHash('sha256')
		.update(JSON.stringify([peopleOf(c), trainingOf(c), duesKey(c), c.sessions]))
		.digest('base64url');
	return [c.name, c.startDate, c.today, n.count, n.last, others].join('|');
}

/** Changes whenever the calendar does for this viewer. Undefined for those who may not open it. */
export async function calendarStamp(db: AppDb, viewer: Viewer, id: string) {
	const c = await open(db, viewer, id);
	return c && (await stampOf(db, c));
}

/** The calendar at a month, by default the one it is in the campaign. */
export async function campaignCalendar(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	id: string,
	month?: string | null
): Promise<CampaignCalendar | undefined> {
	const c = await open(db, viewer, id);
	if (!c) return undefined;
	const at = month && isMonth(month) ? month : monthOf(c.today);
	const { weekStart } = await getSettings(db, viewer.id);
	const days = monthWeeks(at, weekStart).flat();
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
	const [events, notes, upcoming, ahead] = await Promise.all([
		eventsWhere(
			lte(entries.date, days.at(-1)!),
			gte(sql`coalesce(${entries.endDate}, ${entries.date})`, days[0])
		),
		db
			.select({ ...shown, date: sql<null>`null`, endDate: sql<null>`null`, time: sql<null>`null` })
			.from(entries)
			.where(and(readable(c), isNull(entries.date)))
			.orderBy(asc(entries.createdAt)),
		eventsWhere(gt(entries.date, c.today)).limit(UPCOMING),
		aheadFor(db, storage, c, isGm(c) ? undefined : viewer.id)
	]);
	return {
		id: c.id,
		name: c.name,
		manages: c.manages,
		forGm: forGm(c),
		people: peopleOf(c),
		start: c.startDate,
		today: c.today,
		sessions: c.sessions,
		month: at,
		weekStart,
		events: events.map((e) => view(c, e)),
		notes: notes.map((e) => view(c, e)),
		upcoming: upcoming.map((e) => view(c, e)),
		training: trainingOf(c),
		dues: ahead.dues.map((d) => ({ ...d, days: dueDays(d, days[0], days.at(-1)!) })),
		addictions: ahead.addictions.map((a) => ({
			...a,
			days: addictionDays(a, c.today, days[0], days.at(-1)!)
		})),
		recovery: ahead.recovery.map((r) => ({
			...r,
			days: recoveryDays(r).filter((d) => d.date >= days[0] && d.date <= days.at(-1)!)
		})),
		spoilerFree: c.manages && !c.all,
		stamp
	};
}

export interface EntryInput {
	/** The event or note to change; empty for a new one. */
	id: string;
	title: string;
	body: string;
	sharing: string;
	/** For 'some': the ids of the people. */
	sharedWith: string[];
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

/** Who sees an entry, from what the form says. */
function checkedSharing(c: Open, { sharing, sharedWith }: EntryInput) {
	if (!SHARING.includes(sharing as Sharing)) throw new CampaignError('Pick who sees it.');
	if (sharing !== 'some') return { shared: sharing === 'all', sharedWith: [] };
	// Someone may have left since the form was opened.
	const known = new Set([GM, ...c.party.map((m) => m.id)]);
	const picked = [...new Set(sharedWith)].filter((id) => known.has(id));
	if (!picked.length) throw new CampaignError('Pick at least one person to share it with.');
	return { shared: false, sharedWith: picked };
}

async function opened(db: AppDb, viewer: Viewer, id: string) {
	const c = await open(db, viewer, id);
	if (!c) throw new CampaignError('Campaign not found.', 404);
	return c;
}

/** Who made an entry, if the viewer can read it. */
async function ownerOf(db: AppDb, c: Open, id: string): Promise<string | undefined> {
	const [found] = await db
		.select({ ownerId: entries.ownerId })
		.from(entries)
		.where(and(eq(entries.id, id), readable(c)));
	return found?.ownerId;
}

/**
 * Save an event, or a note about the campaign, which only the GM and admins write. Giving a note a
 * date makes it an event.
 */
export async function saveEntry(
	db: AppDb,
	viewer: Viewer,
	campaignId: string,
	kind: 'event' | 'note',
	input: EntryInput
) {
	const c = await opened(db, viewer, campaignId);
	if (kind === 'note' && !c.manages) throw new CampaignError('Campaign not found.', 404);
	const title = input.title.trim().replace(/\s+/g, ' ');
	const body = input.body.trim();
	if (!title) throw new CampaignError(`Give the ${kind} a title.`);
	if (title.length > MAX_NOTE_TITLE)
		throw new CampaignError(`A title can have ${MAX_NOTE_TITLE} characters at most.`);
	if (body.length > MAX_NOTE_BODY)
		throw new CampaignError(`The text can have ${MAX_NOTE_BODY} characters at most.`);
	const values = { title, body, ...checkedTime(kind, input), ...checkedSharing(c, input) };
	if (input.id) {
		const owner = await ownerOf(db, c, input.id);
		if (owner && !changes(c, owner))
			throw new CampaignError(`Only whoever made the ${kind} can change it.`);
		const changed = owner
			? await db
					.update(entries)
					.set({ ...values, updatedAt: sql`clock_timestamp()` })
					.where(eq(entries.id, input.id))
					.returning({ id: entries.id })
			: [];
		if (!changed.length) throw new CampaignError(`That ${kind} was deleted.`, 409);
		return;
	}
	const ownerId = forGm(c) ? c.gmId : viewer.id;
	const most = ownerId === c.gmId ? MAX_NOTES : MAX_PLAYER_EVENTS;
	const [{ n }] = await db
		.select({ n: count() })
		.from(entries)
		.where(and(eq(entries.campaignId, campaignId), eq(entries.ownerId, ownerId)));
	if (n >= most)
		throw new CampaignError(
			`You can have ${most} events and notes in a campaign. Delete some first.`
		);
	await db.insert(entries).values({ id: randomUUID(), campaignId, ownerId, ...values });
}

/** Delete an event or note: for whoever made it, and for the GM and admins what they can see. */
export async function deleteEntry(db: AppDb, viewer: Viewer, campaignId: string, id: string) {
	const c = await opened(db, viewer, campaignId);
	const owner = await ownerOf(db, c, id);
	if (!owner) return;
	if (!c.manages && !changes(c, owner))
		throw new CampaignError('Only whoever made it can delete it.');
	await db.delete(entries).where(eq(entries.id, id));
}
