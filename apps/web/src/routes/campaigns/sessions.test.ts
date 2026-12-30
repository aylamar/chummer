// SPDX-License-Identifier: GPL-3.0-or-later
// Session nights: who plans them, who sees them, and which dates they take.
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { CampaignCalendar } from '#lib/server/campaign-calendar.ts';
import { MAX_SESSIONS } from '#lib/server/campaign-sessions.ts';
import {
	approveRequest,
	createCampaign,
	joinCampaign,
	type CampaignView
} from '#lib/server/campaigns.ts';
import * as schema from '#lib/server/db/schema.ts';
import { PackStorage } from '#lib/server/rules/storage.ts';
import {
	call,
	cleanup,
	db,
	env,
	seedCharacter,
	seedRules,
	signedIn
} from '#lib/server/test-app.ts';
import * as campaignPage from './[id]/+page.server.ts';
import * as page from './[id]/calendar/+page.server.ts';

vi.mock('$app/env/private', async () => (await import('#lib/server/test-app.ts')).env);
vi.mock('$app/server', async () => (await import('#lib/server/test-app.ts')).appServer);

type Who = 'gm' | 'admin' | 'player' | 'requester' | 'outsider';
const people = {} as Record<Who, Awaited<ReturnType<typeof signedIn>>>;
const storage = new PackStorage(env.DATA_DIR);
const settings = { name: 'Seattle', description: '', visibility: 'public', rulesetId: '' };
let core: string;
let campaign: string;

beforeAll(async () => {
	people.admin = await signedIn('boss', 'admin');
	for (const who of ['gm', 'player', 'requester', 'outsider'] as const)
		people[who] = await signedIn(who === 'gm' ? 'gamemaster' : who);
	core = await seedRules();
});
afterAll(cleanup);

beforeEach(async () => {
	await db.delete(schema.campaigns);
	campaign = await createCampaign(db, people.gm.user, settings);
	for (const who of ['player', 'requester'] as const) {
		const characterId = await seedCharacter(people[who].user, core, 'Grit');
		await joinCampaign(db, storage, people[who].user, campaign, { characterId });
		if (who === 'player') await approveRequest(db, storage, people.gm.user, campaign, characterId);
	}
});

const HOUR = 3_600_000;
const soon = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();
const calendar = async (who: Who = 'gm') =>
	(
		(await call(page.load, { ...people[who], params: { id: campaign } })) as {
			calendar: CampaignCalendar;
		}
	).calendar;
const home = async (who: Who) =>
	(await call(campaignPage.load, { ...people[who], params: { id: campaign } })) as {
		campaign: CampaignView;
		stamp: string;
	};
const act = (name: 'session' | 'deleteSession', form: Record<string, string>, who: Who = 'gm') =>
	call(page.actions[name], { ...people[who], params: { id: campaign }, form });
/** A session that began some hours ago. */
const past = async (hours: number) => {
	const id = `past-${hours}`;
	const startsAt = new Date(Date.now() - hours * HOUR);
	await db.insert(schema.campaignSessions).values({ id, campaignId: campaign, startsAt });
	return { id, startsAt: startsAt.toISOString() };
};
const ok = { ok: true };
const gone = { error: 404, message: 'Campaign not found.' };
const says = (message: string, status = 400) => ({
	status,
	data: { message: expect.stringContaining(message) as string }
});

it('shows everyone in the campaign when they meet, the next one first', async () => {
	const before = [(await calendar('player')).stamp, (await home('player')).stamp];
	const [later, next] = [soon(200), soon(30)];
	expect(await act('session', { startsAt: later })).toEqual(ok);
	expect(await act('session', { startsAt: next, details: ' At Dana’s ' }, 'admin')).toEqual(ok);
	const seen = await calendar('player');
	expect(seen.sessions).toMatchObject([
		{ startsAt: next, details: 'At Dana’s' },
		{ startsAt: later, details: '' }
	]);
	expect((await calendar()).sessions).toEqual(seen.sessions);
	// Open pages notice, and the in-game date has nothing to do with it.
	expect(seen.stamp).not.toBe(before[0]);
	expect(seen.today).toBe('2077-05-01');
	const shown = await home('player');
	expect(shown.campaign.nextSession).toEqual(seen.sessions[0]);
	expect(shown.stamp).not.toBe(before[1]);
	// Whoever is not in it sees the public campaign without them.
	for (const who of ['requester', 'outsider'] as const)
		expect((await home(who)).campaign.nextSession).toBeNull();
});

it('lets only the GM and admins plan, change and delete them', async () => {
	await act('session', { startsAt: soon(30) });
	const [{ id }] = (await calendar()).sessions;
	for (const who of ['player', 'outsider'] as const) {
		expect(await act('session', { startsAt: soon(50) }, who)).toEqual(gone);
		expect(await act('session', { id, startsAt: soon(50) }, who)).toEqual(gone);
		expect(await act('deleteSession', { id }, who)).toEqual(gone);
	}
	const moved = soon(60);
	expect(await act('session', { id, startsAt: moved, details: 'Online' })).toEqual(ok);
	expect((await calendar()).sessions).toEqual([{ id, startsAt: moved, details: 'Online' }]);

	// Not through another campaign of one's own either.
	const own = campaign;
	campaign = await createCampaign(db, people.outsider.user, settings);
	expect(await act('session', { id, startsAt: moved }, 'outsider')).toMatchObject(
		says('was deleted', 409)
	);
	expect(await act('deleteSession', { id }, 'outsider')).toEqual(ok);
	campaign = own;
	expect((await calendar()).sessions).toHaveLength(1);

	expect(await act('deleteSession', { id })).toEqual(ok);
	expect((await calendar()).sessions).toEqual([]);
	expect(await act('session', { id, startsAt: moved })).toMatchObject(says('was deleted', 409));
});

it('takes real dates to come, not in-game ones', async () => {
	for (const startsAt of ['', 'Friday', '2077-05-01', '2077-05-01T19:00'])
		expect(await act('session', { startsAt })).toMatchObject(says('Pick a date and time'));
	expect(await act('session', { startsAt: '2077-05-01T19:00:00.000Z' })).toMatchObject(
		says('not one in the game')
	);
	expect(await act('session', { startsAt: soon(-1) })).toMatchObject(says('in the past'));
	expect(await act('session', { startsAt: soon(9), details: 'x'.repeat(501) })).toMatchObject(
		says('500 characters')
	);
	expect((await calendar()).sessions).toEqual([]);
});

it('keeps one that is going on, and drops it once it is over', async () => {
	await past(7);
	const { id, startsAt } = await past(2);
	expect((await calendar('player')).sessions.map((s) => s.id)).toEqual([id]);
	// Its details can change, and it can be put off, but not moved to another time in the past.
	expect(await act('session', { id, startsAt, details: 'Room 2' })).toEqual(ok);
	expect(await act('session', { id, startsAt: soon(-1) })).toMatchObject(says('in the past'));
	expect(await act('session', { id: 'past-7', startsAt: soon(5) })).toMatchObject(
		says('is over', 409)
	);
	expect((await calendar()).sessions).toEqual([{ id, startsAt, details: 'Room 2' }]);
});

it('has a limit on how many are planned', async () => {
	await db.insert(schema.campaignSessions).values(
		Array.from({ length: MAX_SESSIONS }, (_, i) => ({
			id: `s${i}`,
			campaignId: campaign,
			startsAt: new Date(soon(10 + i))
		}))
	);
	expect(await act('session', { startsAt: soon(5) })).toMatchObject(says('Delete some first'));
});
