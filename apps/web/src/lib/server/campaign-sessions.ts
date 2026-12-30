// SPDX-License-Identifier: GPL-3.0-or-later
// Session nights: when the group of a campaign meets to play. These are moments in the real world and
// have nothing to do with the in-game date. The GM and admins plan them, and every player sees them.
import { randomUUID } from 'node:crypto';
import { and, asc, eq, gt } from 'drizzle-orm';
import { MAX_YEARS_AHEAD, SESSION_MS } from '#lib/session-time.ts';
import { CampaignError, managedCampaign } from './campaign-access.ts';
import type { Viewer } from './characters.ts';
import { campaignSessions as sessions } from './db/schema.ts';
import type { AppDb } from './users.ts';

export const MAX_SESSION_DETAILS = 500;
/** Most sessions planned at once in a campaign. */
export const MAX_SESSIONS = 50;

export interface CampaignSession {
	id: string;
	/** When it starts, in UTC as ISO 8601. */
	startsAt: string;
	details: string;
}

/** The sessions of a campaign that are not over, the next one first. The caller checks who may know. */
export async function plannedSessions(db: AppDb, campaignId: string): Promise<CampaignSession[]> {
	const rows = await db
		.select({ id: sessions.id, startsAt: sessions.startsAt, details: sessions.details })
		.from(sessions)
		.where(
			and(
				eq(sessions.campaignId, campaignId),
				gt(sessions.startsAt, new Date(Date.now() - SESSION_MS))
			)
		)
		.orderBy(asc(sessions.startsAt), asc(sessions.id));
	return rows.map((s) => ({ ...s, startsAt: s.startsAt.toISOString() }));
}

export interface SessionInput {
	/** The session to change; empty for a new one. */
	id: string;
	/** In UTC as ISO 8601; the browser works it out from the GM's time zone. */
	startsAt: string;
	details: string;
}

/** When a session starts. `before` is when it did so far, which may be past by now. */
function checkedStart(text: string, before?: string): Date {
	const at = new Date(text);
	if (Number.isNaN(at.getTime()) || at.toISOString() !== text)
		throw new CampaignError('Pick a date and time.');
	if (text === before) return at;
	if (at.getTime() < Date.now())
		throw new CampaignError('That is in the past. Pick a time to come.');
	const last = new Date();
	last.setUTCFullYear(last.getUTCFullYear() + MAX_YEARS_AHEAD);
	if (at > last)
		throw new CampaignError(
			`Pick a real date within the next ${MAX_YEARS_AHEAD} years, not one in the game.`
		);
	return at;
}

/** Plan a session or change one that is not over. For the GM and admins. */
export async function saveSession(
	db: AppDb,
	viewer: Viewer,
	campaignId: string,
	input: SessionInput
) {
	await managedCampaign(db, viewer, campaignId);
	const planned = await plannedSessions(db, campaignId);
	const before = planned.find((s) => s.id === input.id);
	if (input.id && !before) throw new CampaignError('That session was deleted or is over.', 409);
	const details = input.details.trim();
	if (details.length > MAX_SESSION_DETAILS)
		throw new CampaignError(`The details can have ${MAX_SESSION_DETAILS} characters at most.`);
	const values = { startsAt: checkedStart(input.startsAt, before?.startsAt), details };
	if (before) {
		await db.update(sessions).set(values).where(eq(sessions.id, before.id));
		return;
	}
	if (planned.length >= MAX_SESSIONS)
		throw new CampaignError(`You can plan ${MAX_SESSIONS} sessions at once. Delete some first.`);
	await db.insert(sessions).values({ id: randomUUID(), campaignId, ...values });
}

/** Call a session off. For the GM and admins. */
export async function deleteSession(db: AppDb, viewer: Viewer, campaignId: string, id: string) {
	await managedCampaign(db, viewer, campaignId);
	await db.delete(sessions).where(and(eq(sessions.id, id), eq(sessions.campaignId, campaignId)));
}
