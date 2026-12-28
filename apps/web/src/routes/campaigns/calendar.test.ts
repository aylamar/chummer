// SPDX-License-Identifier: GPL-3.0-or-later
// The campaign's calendar: its date, the GM's notes, and what players see of them.
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { MAX_NOTES, type CampaignCalendar } from '#lib/server/campaign-calendar.ts';
import { approveRequest, createCampaign, joinCampaign } from '#lib/server/campaigns.ts';
import * as schema from '#lib/server/db/schema.ts';
import { setSpoilers } from '#lib/server/spoilers.ts';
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
import * as gmPage from './[id]/gm/+page.server.ts';
import * as create from './new/+page.server.ts';
import * as version from '../api/campaigns/[id]/calendar/+server.ts';
import * as career from '../characters/[id]/career/+page.server.ts';

vi.mock('$app/env/private', async () => (await import('#lib/server/test-app.ts')).env);
vi.mock('$app/server', async () => (await import('#lib/server/test-app.ts')).appServer);

type Session = Awaited<ReturnType<typeof signedIn>>;
type Who = 'gm' | 'admin' | 'player' | 'requester' | 'outsider';
const people = {} as Record<Who, Session>;
const storage = new PackStorage(env.DATA_DIR);
const settings = { name: 'Seattle', description: '', visibility: 'public', rulesetId: '' };
let core: string;
let campaign: string;
let grit: string;

beforeAll(async () => {
	people.gm = await signedIn('gamemaster');
	people.admin = await signedIn('boss', 'admin');
	for (const who of ['player', 'requester', 'outsider'] as const) people[who] = await signedIn(who);
	core = await seedRules();
});
afterAll(cleanup);

const ask = async (who: Who) => {
	const characterId = await seedCharacter(people[who].user, core, 'Grit');
	await joinCampaign(db, storage, people[who].user, campaign, { characterId });
	return characterId;
};
beforeEach(async () => {
	await db.delete(schema.campaigns);
	campaign = await createCampaign(db, people.gm.user, settings);
	grit = await ask('player');
	await approveRequest(db, storage, people.gm.user, campaign, grit);
	await ask('requester');
});

const load = async (who: Who, month?: string) =>
	call(page.load, {
		...people[who],
		params: { id: campaign },
		url: month ? `/?month=${month}` : '/'
	}) as Promise<{ calendar: CampaignCalendar }>;
const calendar = async (who: Who = 'gm', month?: string) => (await load(who, month)).calendar;
const act = (name: keyof typeof page.actions, form: Record<string, string>, who: Who = 'gm') =>
	call(page.actions[name], { ...people[who], params: { id: campaign }, form });
const note = (form: Record<string, string>, who?: Who) => act('note', form, who);
const titles = (list: { title: string }[]) => list.map((n) => n.title);
const ok = { ok: true };
const gone = { error: 404, message: 'Campaign not found.' };
const says = (message: string | RegExp, status = 400) => ({
	status,
	data: { message: expect.stringMatching(message) as string }
});

it('starts on May 1, 2077 and moves as the GM says', async () => {
	expect(await calendar()).toMatchObject({
		start: '2077-05-01',
		today: '2077-05-01',
		month: '2077-05',
		manages: true
	});
	expect(await act('advance', { unit: 'day' })).toEqual(ok);
	expect(await act('advance', { unit: 'week' })).toEqual(ok);
	expect(await act('advance', { unit: 'month' })).toEqual(ok);
	expect((await calendar('player')).today).toBe('2077-06-09');
	expect(await act('advance', { unit: 'year' })).toMatchObject(says('how far'));
	expect(await act('today', { date: '2077-05-20' })).toEqual(ok);
	expect(await act('today', { date: '2077-04-30' })).toMatchObject(says('before the campaign'));
	expect(await act('today', { date: 'tomorrow' })).toMatchObject(says('Pick a date'));
	expect((await calendar()).today).toBe('2077-05-20');
	await act('today', { date: '8999-12-31' });
	expect(await act('advance', { unit: 'day' })).toMatchObject(says('ends here'));
	// Two at once both count.
	await act('today', { date: '2077-05-20' });
	await Promise.all([act('advance', { unit: 'day' }), act('advance', { unit: 'day' })]);
	expect((await calendar()).today).toBe('2077-05-22');
});

it('starts on another day if the GM picks one, also later', async () => {
	const made = (await call(create.actions.default, {
		...people.gm,
		form: { ...settings, startDate: '2080-03-03' }
	})) as { redirect: string };
	campaign = made.redirect.split('/').at(-1)!;
	expect(await calendar()).toMatchObject({ start: '2080-03-03', today: '2080-03-03' });
	const update = (startDate: string) =>
		call(campaignPage.actions.update, {
			...people.gm,
			params: { id: campaign },
			form: { ...settings, startDate }
		});
	// Nothing has happened yet, so today moves along.
	await update('2075-01-01');
	expect(await calendar()).toMatchObject({ start: '2075-01-01', today: '2075-01-01' });
	await act('advance', { unit: 'month' });
	await update('2075-01-15');
	expect(await calendar()).toMatchObject({ start: '2075-01-15', today: '2075-02-01' });
	expect(await update('2075-02-02')).toMatchObject(says('already reached February 1, 2075'));
	expect(await update('2075-02-30')).toMatchObject(says('Pick the day'));
	await update('');
	expect((await calendar()).start).toBe('2075-01-15');
});

it('shows players the notes that the GM shares, and nothing of the others', async () => {
	await note({ title: 'Ambush', body: 'Halloweeners', date: '2077-05-03' });
	await note({ title: 'Meet Mr. Johnson', date: '2077-05-02', shared: 'on' });
	await note({ title: 'Safehouse', shared: 'on' });
	await note({ title: 'The traitor' });
	await note({ title: 'Election', date: '2077-08-01' });
	const all = await calendar();
	expect(titles(all.dated)).toEqual(['Meet Mr. Johnson', 'Ambush']);
	expect(titles(all.undated)).toEqual(['Safehouse', 'The traitor']);
	expect(titles(all.upcoming)).toEqual(['Meet Mr. Johnson', 'Ambush', 'Election']);
	expect(titles((await calendar('gm', '2077-08')).dated)).toEqual(['Election']);
	expect((await calendar('gm', 'nonsense')).month).toBe('2077-05');

	const seen = await calendar('player');
	expect(seen.manages).toBe(false);
	expect(titles(seen.dated)).toEqual(['Meet Mr. Johnson']);
	expect(titles(seen.undated)).toEqual(['Safehouse']);
	expect(titles(seen.upcoming)).toEqual(['Meet Mr. Johnson']);
	expect((await calendar('player', '2077-08')).dated).toEqual([]);
	expect(JSON.stringify(seen)).not.toMatch(/Ambush|Halloweeners|traitor|Election/);
});

it('keeps private notes from admins until they ask for spoilers', async () => {
	const stamp = async (who: Who) => {
		const res = (await call(version.GET, { ...people[who], params: { id: campaign } })) as Response;
		return ((await res.json()) as { stamp: string }).stamp;
	};
	await note({ title: 'Safehouse', shared: 'on' });
	const before = [await calendar('admin'), await stamp('admin')];
	expect(before[0]).toMatchObject({ manages: true, spoilerFree: true });
	// Neither the page nor its stamp says that there are more.
	await note({ title: 'The traitor' });
	await note({ title: 'Ambush', date: '2077-05-03' });
	expect([await calendar('admin'), await stamp('admin')]).toEqual(before);
	expect((await calendar('player')).spoilerFree).toBe(false);

	await setSpoilers(db, people.admin.user, true);
	expect(await calendar('admin')).toEqual(await calendar());
	expect(await calendar()).toMatchObject({
		spoilerFree: false,
		dated: [{ title: 'Ambush' }],
		undated: [{ title: 'Safehouse' }, { title: 'The traitor' }]
	});
	await setSpoilers(db, people.admin.user, false);
	expect(titles((await calendar('admin')).undated)).toEqual(['Safehouse']);
});

it('changes and deletes notes, and refuses what makes no sense', async () => {
	await note({ title: '  Big   run ', body: ' Bring grenades ', date: '2077-05-10' });
	const [made] = (await calendar()).dated;
	expect(made).toMatchObject({ title: 'Big run', body: 'Bring grenades', shared: false });
	await note({ noteId: made.id, title: 'Small run', shared: 'on' });
	expect(await calendar()).toMatchObject({
		dated: [],
		undated: [{ id: made.id, title: 'Small run', body: '', date: null, shared: true }]
	});
	expect(await note({ title: ' ' })).toMatchObject(says('title'));
	expect(await note({ title: 'x'.repeat(121) })).toMatchObject(says('120'));
	expect(await note({ title: 'x', body: 'x'.repeat(5001) })).toMatchObject(says('5000'));
	expect(await note({ title: 'x', date: '2077-02-30' })).toMatchObject(says('Pick a date'));

	// Nothing reaches a note through another campaign.
	const mine = campaign;
	campaign = await createCampaign(db, people.gm.user, settings);
	expect(await note({ noteId: made.id, title: 'Moved' })).toMatchObject(says('was deleted', 409));
	await act('deleteNote', { noteId: made.id });
	campaign = mine;
	expect(titles((await calendar()).undated)).toEqual(['Small run']);
	expect(await act('deleteNote', { noteId: made.id })).toEqual(ok);
	expect((await calendar()).undated).toEqual([]);

	await db.insert(schema.campaignNotes).values(
		Array.from({ length: MAX_NOTES }, (_, i) => ({
			id: `n${i}`,
			campaignId: campaign,
			title: 'x'
		}))
	);
	expect(await note({ title: 'One more' })).toMatchObject(says('Delete some'));
});

it('is open to the campaign, and changed by its GM and admins only', async () => {
	const stamp = (who: Who) => call(version.GET, { ...people[who], params: { id: campaign } });
	for (const who of ['requester', 'outsider'] as const) {
		expect(await load(who)).toEqual({ error: 404, message: 'Campaign not found' });
		expect(await stamp(who)).toMatchObject({ error: 404 });
	}
	await note({ title: 'Kept' });
	const [{ id }] = (await calendar()).undated;
	for (const who of ['player', 'requester', 'outsider'] as const) {
		expect(await act('today', { date: '2078-01-01' }, who)).toEqual(gone);
		expect(await act('advance', { unit: 'day' }, who)).toEqual(gone);
		expect(await note({ title: 'Mine' }, who)).toEqual(gone);
		expect(await note({ noteId: id, title: 'Mine' }, who)).toEqual(gone);
		expect(await act('deleteNote', { noteId: id }, who)).toEqual(gone);
	}
	expect(await calendar()).toMatchObject({ today: '2077-05-01', undated: [{ title: 'Kept' }] });
	expect(await act('advance', { unit: 'day' }, 'admin')).toEqual(ok);

	const login = { redirect: '/login' };
	expect(await call(page.load, { params: { id: campaign } })).toEqual(login);
	for (const action of Object.values(page.actions))
		expect(await call(action, { params: { id: campaign }, form: {} })).toEqual(login);
	expect(await call(version.GET, { params: { id: campaign } })).toMatchObject({ error: 401 });
});

it('gives a new stamp for what the viewer can see, and only that', async () => {
	const stamp = async (who: Who) => {
		const res = (await call(version.GET, {
			...people[who],
			params: { id: campaign }
		})) as Response;
		return ((await res.json()) as { stamp: string }).stamp;
	};
	let [gm, player] = [await stamp('gm'), await stamp('player')];
	expect((await calendar()).stamp).toBe(gm);
	const expectNew = async (who: { gm: boolean; player: boolean }) => {
		const now = [await stamp('gm'), await stamp('player')];
		expect([now[0] !== gm, now[1] !== player]).toEqual([who.gm, who.player]);
		[gm, player] = now;
	};
	await note({ title: 'Secret' });
	await expectNew({ gm: true, player: false });
	const [{ id }] = (await calendar()).undated;
	await note({ noteId: id, title: 'Known', shared: 'on' });
	await expectNew({ gm: true, player: true });
	await note({ noteId: id, title: 'Secret again' });
	await expectNew({ gm: true, player: true });
	await act('advance', { unit: 'day' });
	await expectNew({ gm: true, player: true });
	await act('deleteNote', { noteId: id });
	await expectNew({ gm: true, player: false });
});

it('shows the date elsewhere, to those in the campaign', async () => {
	await act('today', { date: '2077-06-01' });
	const view = async (who: Who) =>
		(
			(await call(campaignPage.load, { ...people[who], params: { id: campaign } })) as {
				campaign: { today: string | null; startDate: string | null };
			}
		).campaign;
	expect(await view('gm')).toMatchObject({ today: '2077-06-01', startDate: '2077-05-01' });
	expect(await view('player')).toMatchObject({ today: '2077-06-01', startDate: null });
	expect(await view('outsider')).toMatchObject({ today: null, startDate: null });
	const opts = { ...people.gm, params: { id: campaign } };
	expect(await call(gmPage.load, opts)).toMatchObject({ screen: { today: '2077-06-01' } });
	const own = { ...people.player, params: { id: grit } };
	expect(await call(career.load, own)).toMatchObject({ time: { today: '2077-06-01' } });
	const free = await seedCharacter(people.player.user, core, 'Loner');
	expect(await call(career.load, { ...own, params: { id: free } })).toMatchObject({
		time: null
	});
});
