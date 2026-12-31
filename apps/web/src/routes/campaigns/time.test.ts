// SPDX-License-Identifier: GPL-3.0-or-later
// Time passing in a campaign: day-job pay, lifestyle costs, and who confirms them.
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { balances, expenseLog, parseCharacter, type Character } from '@chummer/engine';
import type { CampaignCalendar } from '#lib/server/campaign-calendar.ts';
import { approveRequest, createCampaign, joinCampaign } from '#lib/server/campaigns.ts';
import { passTime, type CampaignTime, type CharacterTime } from '#lib/server/campaign-time.ts';
import type { GmScreen } from '#lib/server/gm-screen.ts';
import type { TrainingItem } from '#lib/rules/training.ts';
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
import * as calendar from './[id]/calendar/+page.server.ts';
import * as gmPage from './[id]/gm/+page.server.ts';
import * as page from './[id]/time/+page.server.ts';
import * as gmVersion from '../api/campaigns/[id]/version/+server.ts';
import * as edit from '../api/characters/[id]/edit/+server.ts';
import * as version from '../api/characters/[id]/version/+server.ts';
import * as sheetPage from '../characters/[id]/+page.server.ts';
import * as build from '../characters/[id]/build/+page.server.ts';
import * as career from '../characters/[id]/career/+page.server.ts';

vi.mock('$app/env/private', async () => (await import('#lib/server/test-app.ts')).env);
vi.mock('$app/server', async () => (await import('#lib/server/test-app.ts')).appServer);

type Who = 'gm' | 'player' | 'outsider' | 'admin';
const people = {} as Record<Who, Awaited<ReturnType<typeof signedIn>>>;
const storage = new PackStorage(env.DATA_DIR);
const settings = { name: 'Seattle', description: '', visibility: 'public', rulesetId: '' };
let core: string;
let campaign: string;
let grit: string;

beforeAll(async () => {
	people.gm = await signedIn('gamemaster');
	people.admin = await signedIn('boss', 'admin');
	people.player = await signedIn('player');
	people.outsider = await signedIn('outsider');
	core = await seedRules();
});
afterAll(cleanup);

it('goes on for the others when a character cannot be worked out', async () => {
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	const ace = await add('Ace', { nuyen: 100, lifestyles: [lifestyle('low', 'Low', 1)] });
	await call(gmPage.actions.startCombat, {
		...people.gm,
		params: { id: campaign },
		form: { fighter: [grit, ace] }
	});
	await db.update(schema.characters).set({ doc: {} }).where(eq(schema.characters.id, grit));
	const load = async (handler: unknown, who: Who = 'gm') =>
		await call(handler, { ...people[who], params: { id: campaign } });

	const { screen } = (await load(gmPage.load)) as { screen: GmScreen };
	expect(screen.broken).toEqual([{ id: grit, name: 'Grit', npc: false }]);
	expect(screen.characters.map((c) => c.name)).toEqual(['Ace']);
	expect(screen.combat!.fighters.map((f) => f.name).sort()).toEqual(['Ace', 'Grit']);
	const order = (await load(campaignPage.load, 'player')) as {
		turns: { order: { fighters: unknown[] } };
	};
	expect(order.turns.order.fighters).toHaveLength(2);
	const roll = { ...people.gm, params: { id: campaign }, form: {} };
	expect(await call(gmPage.actions.roll, roll)).not.toHaveProperty('error');

	const { time } = (await load(page.load)) as { time: CampaignTime };
	expect(time.characters).toMatchObject([
		{ name: 'Ace', skipped: null },
		{ name: 'Grit', skipped: 'broken', waiting: null }
	]);
	await passTime(db, storage, people.gm.user, campaign, { from: time.today, to: '2077-07-01' });
	const after = (await load(page.load)) as { time: CampaignTime };
	expect(after.time.characters[0].waiting!.dues.lifestyles[0].due).toBeGreaterThan(0);
	expect(log).toHaveBeenCalled();
	log.mockRestore();
});

it('shows a campaign where someone is paid for longer than there are dates', async () => {
	await change(grit, (doc) => {
		doc.lifestyles = [{ ...doc.lifestyles[0], ...lifestyle('s', 'Street', 100_000_000) }];
	});
	const kept = { s: { until: '+085410-05-01', months: 1_000_000 } };
	for (const lifestyles of [{} as typeof kept, kept]) {
		await db.update(schema.campaignCharacters).set({ lifestyles });
		const at = { ...people.gm, params: { id: campaign } };
		expect(await call(gmPage.load, at)).toMatchObject({ screen: { broken: [] } });
		for (const url of ['/', '/?to=2078-01-01'])
			expect(await call(page.load, { ...at, url })).toMatchObject({
				time: {
					characters: [{ waiting: { dues: { lifestyles: [{ paidUntil: '8999-12-31', due: 0 }] } } }]
				}
			});
	}
});

const docOf = async (id = grit) => {
	const [row] = await db.select().from(schema.characters).where(eq(schema.characters.id, id));
	return parseCharacter(row.doc);
};
const change = async (id: string, edit: (doc: Character) => void, career = true) => {
	const doc = await docOf(id);
	edit(doc);
	await db.update(schema.characters).set({ doc, career }).where(eq(schema.characters.id, id));
};
const lifestyle = (id: string, name: string, months = 1) => ({
	id,
	name,
	baseLifestyle: name,
	months
});
/** A character in the campaign with nuyen, qualities and lifestyles. */
async function add(
	name: string,
	o: { nuyen?: number; qualities?: string[]; lifestyles?: ReturnType<typeof lifestyle>[] }
) {
	const id = await seedCharacter(people.player.user, core, name);
	await joinCampaign(db, storage, people.player.user, campaign, { characterId: id });
	await approveRequest(db, storage, people.gm.user, campaign, id);
	await change(id, (doc) => {
		const parsed = parseCharacter({
			...doc,
			expenses: [
				{ date: '2077-04-01T00:00:00', amount: o.nuyen ?? 0, reason: 'Start', type: 'Nuyen' }
			],
			qualities: (o.qualities ?? []).map((q, i) => ({ id: `q${i}`, name: q })),
			lifestyles: o.lifestyles ?? []
		});
		Object.assign(doc, parsed);
	});
	return id;
}
beforeEach(async () => {
	await db.delete(schema.campaigns);
	campaign = await createCampaign(db, people.gm.user, settings);
	grit = await add('Grit', {
		nuyen: 3000,
		qualities: ['Day Job (20 hrs)', 'Fame: Local'],
		lifestyles: [lifestyle('low', 'Low')]
	});
});

const load = (to = '', who: Who = 'gm') =>
	call(page.load, {
		...people[who],
		params: { id: campaign },
		url: to ? `/?to=${to}` : '/'
	}) as Promise<{ time: CampaignTime; stamp: string }>;
const row = async (to = '', id = grit) =>
	(await load(to)).time.characters.find((c) => c.id === id)!;
type Form = Record<string, string | string[]>;
const act = (name: keyof typeof page.actions, form: Form, who: Who = 'gm') =>
	call(page.actions[name], { ...people[who], params: { id: campaign }, form });
const move = (name: 'advance' | 'today' | 'set' | 'back', form: Form) =>
	call(calendar.actions[name], { ...people.gm, params: { id: campaign }, form });
const training = (days: number): TrainingItem => ({
	...{ id: 't', name: 'Body 4', karma: 5, days, done: 0, paused: false, delayed: false },
	command: { type: 'improveAttribute', abbrev: 'BOD' }
});
const today = async () => (await load()).time.today;
/** Move on with everyone, or those given. */
const pass = async (to: string, include?: string[]) => {
	const { time } = await load();
	const shown = time.characters.map((c) => c.id);
	return act('pass', { from: time.today, to, shown, include: include ?? shown });
};
const mine = async (id = grit, who: Who = 'player') =>
	(
		(await call(sheetPage.load, { ...people[who], params: { id } })) as {
			time: CharacterTime | null;
		}
	).time;
const confirm = async (id = grit, stamp?: string) =>
	call(sheetPage.actions.settle, {
		...people.player,
		params: { id },
		form: { stamp: stamp ?? (await mine(id))!.waiting!.stamp }
	});
const nuyen = async (id = grit) => balances(await docOf(id)).nuyen;
const ok = { ok: true };
const says = (message: RegExp, status = 400) => ({
	status,
	data: { message: expect.stringMatching(message) as string }
});
const timePage = () => `/campaigns/${campaign}/time`;

it('shows the GM the costs before time passes, then waits for the player', async () => {
	expect(await move('advance', { unit: 'day' })).toEqual(ok);
	expect(await move('advance', { unit: 'month' })).toEqual({
		redirect: `${timePage()}?to=2077-06-02`
	});
	expect(await today()).toBe('2077-05-02');
	expect(await row('2077-06-02')).toMatchObject({
		skipped: null,
		waiting: {
			dues: {
				// 2,500 for 20 hours, doubled by local fame.
				pay: { months: ['2077-05'], monthly: 5000, total: 5000 },
				// Paid from May 1 for the month on the sheet.
				lifestyles: [
					{ paidUntil: '2077-06-01', due: 1, affordable: 1, cost: 2000, next: '2077-07-01' }
				],
				balance: 3000,
				after: 6000,
				short: 0
			}
		}
	});
	expect(await pass('2077-06-02')).toEqual({ redirect: timePage() });
	expect(await today()).toBe('2077-06-02');
	expect(await nuyen()).toBe(3000);

	expect((await mine())!.waiting!.dues).toMatchObject({ after: 6000 });
	// Only the player is asked. The GM sees it on their own pages.
	expect((await mine(grit, 'gm'))!.mine).toBe(false);
	const at = { ...people.gm, params: { id: campaign } };
	expect(await call(gmPage.load, at)).toMatchObject({ screen: { dues: 1 } });
	expect(await call(campaignPage.load, at)).toMatchObject({ waiting: [] });
	expect(await call(campaignPage.load, { ...at, ...people.player })).toMatchObject({
		waiting: [{ id: grit, name: 'Grit' }]
	});

	expect(await confirm()).toEqual(ok);
	const doc = await docOf();
	expect(expenseLog(doc, 'Nuyen').slice(1)).toMatchObject([
		{
			date: '2077-06-02T00:00:00',
			amount: 5000,
			reason: 'Pay for May 2077: Day Job (20 hrs), Fame: Local'
		},
		{ date: '2077-06-02T00:00:00', amount: -2000, reason: 'Lifestyle Low', balance: 6000 }
	]);
	expect(doc.lifestyles[0].months).toBe(2);
	expect((await mine())!.waiting!.asks).toBe(false);
	expect((await row()).waiting!.dues).toMatchObject({
		pay: null,
		lifestyles: [{ due: 0, paidUntil: '2077-07-01' }]
	});
	const [last] = await db
		.select()
		.from(schema.characterVersions)
		.where(eq(schema.characterVersions.kind, 'time'));
	expect(last).toMatchObject({
		actorId: people.player.user.id,
		summary: 'Seattle, June 2, 2077: 5,000¥ of pay, 2,000¥ for Low.'
	});
	// Confirming twice books it once.
	expect(await confirm(grit, 'x')).toMatchObject(says(/changed since/, 409));
	expect(await nuyen()).toBe(6000);
});

it('uses months paid ahead first, and takes back what is undone', async () => {
	const send = async (commands: unknown[]) => {
		const [{ version }] = await db
			.select({ version: schema.characters.version })
			.from(schema.characters)
			.where(eq(schema.characters.id, grit));
		return call(edit.POST, { ...people.player, params: { id: grit }, json: { version, commands } });
	};
	await pass('2077-05-10');
	await send([{ type: 'payLifestyle', id: 'low' }]);
	expect((await row()).waiting!.dues.lifestyles[0].paidUntil).toBe('2077-07-01');
	await pass('2077-06-10');
	expect((await row()).waiting!.dues.lifestyles[0].due).toBe(0);
	const index = (await docOf()).expenses.findIndex((e) => e.undo?.kind === 'IncreaseLifestyle');
	await send([{ type: 'undoExpense', index }]);
	expect((await row()).waiting!.dues.lifestyles[0].due).toBe(1);
});

it('flags what cannot be paid, books the rest, and lets the GM decide', async () => {
	const poor = await add('Poor', { nuyen: 2500, lifestyles: [lifestyle('low', 'Low')] });
	const broke = await add('Broke', { nuyen: 5, lifestyles: [lifestyle('low', 'Low')] });
	await pass('2077-07-15');
	expect((await row('', poor)).waiting!.dues).toMatchObject({
		pay: null,
		lifestyles: [{ due: 2, affordable: 1 }],
		after: 500,
		short: 1500
	});
	expect(await confirm(poor)).toEqual(ok);
	expect(await nuyen(poor)).toBe(500);
	expect((await row('', poor)).waiting!.dues).toMatchObject({
		lifestyles: [{ due: 1, affordable: 0 }]
	});
	expect(await confirm(broke)).toMatchObject(says(/not enough nuyen for any/));
	expect(await call(gmPage.load, { ...people.gm, params: { id: campaign } })).toMatchObject({
		screen: {
			characters: [
				{ name: 'Broke', shortNuyen: 3995 },
				{ name: 'Grit', shortNuyen: 0, shortKarma: 0 },
				{ name: 'Poor', shortNuyen: 1500 }
			]
		}
	});

	expect(await act('waive', { characterId: broke })).toEqual({
		done: 'Cleared without booking anything.'
	});
	expect((await row('', broke)).waiting!.dues).toMatchObject({
		short: 0,
		lifestyles: [{ due: 0, paidUntil: '2077-08-01' }]
	});
	expect(await nuyen(broke)).toBe(5);

	// The GM books it for a player who does not answer.
	const { stamp } = (await row()).waiting!;
	expect(await act('settle', { characterId: grit, stamp })).toEqual({
		done: 'Booked on the character.'
	});
	// Two months of pay and of rent.
	expect(await nuyen()).toBe(3000 + 10_000 - 4000);
	expect((await docOf()).lifestyles[0].months).toBe(3);
});

it('leaves out whom the GM leaves out, and those still in creation', async () => {
	const away = await add('Away', {
		lifestyles: [lifestyle('low', 'Low')],
		qualities: ['Day Job (20 hrs)']
	});
	const draft = await add('Draft', { lifestyles: [lifestyle('low', 'Low')] });
	await change(draft, (d) => void (d.created = false), false);
	const lost = await add('Lost', {});
	await db.update(schema.characters).set({ rulesetId: null }).where(eq(schema.characters.id, lost));
	expect(await row('2077-06-01', draft)).toMatchObject({ skipped: 'creation', waiting: null });
	expect(await row('2077-06-01', lost)).toMatchObject({ skipped: 'ruleset', waiting: null });
	await pass('2077-06-15', [grit]);
	expect((await row()).waiting!.dues).toMatchObject({ pay: { total: 5000 } });
	expect((await row('', away)).waiting!.dues).toMatchObject({
		pay: null,
		lifestyles: [{ due: 0, paidUntil: '2077-07-01' }]
	});
	expect((await mine(draft))!.waiting).toBeNull();
	expect(await act('waive', { characterId: draft })).toMatchObject(says(/no longer in/));
	expect(await call(build.load, { ...people.player, params: { id: draft } })).toMatchObject({
		timeStamp: '2077-06-15:0'
	});
	// The next month counts for them again.
	await pass('2077-07-15');
	expect((await row('', away)).waiting!.dues).toMatchObject({
		pay: { months: ['2077-06'] },
		lifestyles: [{ due: 1 }]
	});
});

it('counts no day twice when the date is set back', async () => {
	await pass('2077-06-15');
	expect(await move('today', { date: '2077-05-20' })).toEqual(ok);
	// The rent is not due yet on this day, the pay still waits.
	expect((await row()).waiting!.dues).toMatchObject({
		pay: { months: ['2077-05'] },
		lifestyles: [{ due: 0 }]
	});
	await pass('2077-06-20');
	expect((await row()).waiting!.dues).toMatchObject({
		pay: { months: ['2077-05'] },
		lifestyles: [{ due: 1 }]
	});
	expect(await move('today', { date: '2077-07-01' })).toEqual({
		redirect: `${timePage()}?to=2077-07-01`
	});
});

it('goes back a day at a time, and what happened stays', async () => {
	await db
		.update(schema.campaignCharacters)
		.set({ training: [training(5)] })
		.where(eq(schema.campaignCharacters.characterId, grit));
	expect(await move('advance', { unit: 'day' })).toEqual(ok);
	expect(await move('back', {})).toEqual(ok);
	expect(await today()).toBe('2077-05-01');
	expect((await row()).training).toMatchObject([{ done: 1 }]);
	// The day does not count again.
	expect(await move('advance', { unit: 'day' })).toEqual(ok);
	expect((await row()).training).toMatchObject([{ done: 1 }]);
	expect(await move('advance', { unit: 'day' })).toEqual(ok);
	expect((await row()).training).toMatchObject([{ done: 2 }]);
	await move('back', {});
	await move('back', {});
	expect(await move('back', {})).toMatchObject(says(/before the campaign starts/));
	expect(await today()).toBe('2077-05-01');
});

it('sets the date without time passing', async () => {
	const at = eq(schema.campaignCharacters.characterId, grit);
	const read = async () => (await db.select().from(schema.campaignCharacters).where(at))[0];
	await pass('2077-06-03');
	const craving = { next: '2077-06-10', clean: '2077-06-01', withdrawal: null };
	const drug = { name: 'Cram', rating: 4, threshold: 2, type: 'Psychological' };
	const health = (o: { next: string; clean: string; off: string; night: string }) => ({
		addictions: {
			cravings: { q: { ...craving, next: o.next, clean: o.clean } },
			drugs: [{ ...drug, since: o.clean, last: o.clean }]
		},
		recovery: {
			rest: { since: o.clean, next: o.off, stunDay: o.night, stunTests: 2 },
			care: null,
			nights: [{ date: o.night, slept: true }]
		},
		busy: [o.off]
	});
	await db
		.update(schema.campaignCharacters)
		.set({
			training: [training(5)],
			...health({ next: '2077-06-10', clean: '2077-06-01', off: '2077-06-04', night: '2077-06-03' })
		})
		.where(at);
	const ends = async () =>
		(
			(await call(calendar.load, { ...people.gm, params: { id: campaign }, url: '/' })) as {
				calendar: CampaignCalendar;
			}
		).calendar.training[0].end;
	expect(await ends()).toBe('2077-06-09');
	const before = await read();
	const waits = (await row()).waiting!.dues;

	expect(await move('set', { date: '2077-08-13' })).toEqual(ok);
	expect(await today()).toBe('2077-08-13');
	expect(await ends()).toBe('2077-08-19');
	const after = await read();
	expect(after).toMatchObject({
		settled: '2077-08-13',
		owedPay: before.owedPay,
		training: before.training,
		...health({ next: '2077-08-20', clean: '2077-08-11', off: '2077-08-14', night: '2077-08-13' })
	});
	expect(after.revision).toBeGreaterThan(before.revision);
	const { pay, lifestyles, short } = (await row()).waiting!.dues;
	expect({ pay, short, due: lifestyles[0].due }).toEqual({
		pay: waits.pay,
		short: waits.short,
		due: waits.lifestyles[0].due
	});

	// Back to where it was, also for a character that cannot be read.
	await db.update(schema.characters).set({ doc: {} }).where(eq(schema.characters.id, grit));
	expect(await move('set', { date: '2077-06-03' })).toEqual(ok);
	expect(await read()).toMatchObject({
		settled: before.settled,
		busy: before.busy,
		addictions: before.addictions,
		recovery: before.recovery
	});

	expect(await move('set', { date: '2077-04-30' })).toMatchObject(says(/before the campaign/));
	expect(await move('set', { date: 'soon' })).toMatchObject(says(/Pick a date/));
	const { revision } = await read();
	expect(await move('set', { date: '2077-06-03' })).toEqual(ok);
	expect((await read()).revision).toBe(revision);
});

it('charges a hospital by the day, and nothing for what is free or owned', async () => {
	const hurt = await add('Hurt', {
		nuyen: 100_000,
		lifestyles: [
			lifestyle('bed', 'Hospitalized, Basic', 3),
			lifestyle('street', 'Street'),
			lifestyle('house', 'Low', 100)
		]
	});
	await pass('2077-05-10');
	expect((await row('', hurt)).waiting!.dues.lifestyles).toMatchObject([
		// Paid until May 4, so May 4 to 10 are due.
		{ unit: 'day', cost: 500, due: 7, next: '2077-05-11' },
		{ due: 0 },
		{ purchased: true, due: 0 }
	]);
	await confirm(hurt);
	expect(await nuyen(hurt)).toBe(96_500);
	expect((await docOf(hurt)).expenses).toHaveLength(2);
});

it('lets the GM correct the date paid until, the pay and the fame bonus', async () => {
	const until = (date: string, lifestyleId = 'low') =>
		act('until', { characterId: grit, lifestyleId, date });
	expect(await until('2077-09-01')).toEqual({ done: 'Date changed.' });
	expect((await row()).waiting!.dues.lifestyles[0].paidUntil).toBe('2077-09-01');
	expect(await until('soon')).toMatchObject(says(/Pick a date/));
	expect(await until('2077-09-01', 'gone')).toMatchObject(says(/no longer on/));

	await pass('2077-06-01');
	const old = (await mine())!;
	const pay = {
		job10: '1',
		job20: '3000',
		job40: '3',
		fameLocal: '1.5',
		fameNational: '4',
		fameMegacorporate: '6',
		fameGlobal: '10'
	};
	expect(await act('pay', pay)).toEqual({ done: 'Pay changed.' });
	expect(await act('pay', { ...pay, job10: '' })).toMatchObject(says(/Enter numbers/));
	expect(await act('pay', { ...pay, fameLocal: '-1' })).toMatchObject(says(/Enter numbers/));
	const now = (await mine())!;
	expect(now.waiting!.dues.pay).toMatchObject({ total: 4500 });
	expect(now.stamp).not.toBe(old.stamp);
	// What the player saw is not what would be booked now.
	expect(await confirm(grit, old.waiting!.stamp)).toMatchObject(says(/changed since/, 409));
	expect(await nuyen()).toBe(3000);
});

it('refuses to move on from costs that are out of date, and moves once for each press', async () => {
	const { time } = await load('2077-06-01');
	await move('advance', { unit: 'day' });
	const stale = { from: time.today, to: '2077-06-01', shown: [grit], include: [grit] };
	expect(await act('pass', stale)).toMatchObject(says(/has changed since/, 409));
	expect(await act('pass', { ...stale, to: '2077-04-01' })).toMatchObject(says(/later date/));
	await Promise.all([move('advance', { unit: 'day' }), move('advance', { unit: 'day' })]);
	expect(await today()).toBe('2077-05-04');
});

it('books what waits once when it is confirmed twice at the same time', async () => {
	await pass('2077-06-15');
	const { stamp } = (await row()).waiting!;
	await Promise.all([confirm(grit, stamp), act('settle', { characterId: grit, stamp })]);
	expect(await nuyen()).toBe(6000);
});

it('gives open pages a new stamp, the same as the one they were loaded with', async () => {
	const stamp = async (handler: unknown, who: Who, id: string) =>
		(
			(await ((await call(handler, { ...people[who], params: { id } })) as Response).json()) as {
				stamp: string;
			}
		).stamp;
	const player = () => stamp(version.GET, 'player', grit);
	const gm = () => stamp(gmVersion.GET, 'gm', campaign);
	const before = [await player(), await gm()];
	await pass('2077-06-15');
	const after = [await player(), await gm()];
	expect(after[0]).not.toBe(before[0]);
	expect(after[1]).not.toBe(before[1]);
	expect((await load()).stamp).toBe(after[1]);
	const open = (await call(career.load, { ...people.player, params: { id: grit } })) as {
		state: { version: number };
		time: CharacterTime;
	};
	expect(`${open.state.version} ${open.time.stamp}`).toBe(after[0]);
	expect(open.time.waiting!.asks).toBe(true);
	await act('until', { characterId: grit, lifestyleId: 'low', date: '2077-08-01' });
	expect(await player()).not.toBe(after[0]);
});

it('is for the GM, and each character for its player', async () => {
	await pass('2077-06-15');
	const { stamp } = (await row()).waiting!;
	const other = await createCampaign(db, people.outsider.user, settings);
	for (const who of ['player', 'outsider'] as const) {
		expect(await load('', who)).toMatchObject({ error: 404 });
		for (const name of ['pass', 'settle', 'waive', 'until', 'pay'] as const)
			expect([
				name,
				await act(
					name,
					{ characterId: grit, stamp, from: '2077-06-15', to: '2077-07-01', date: '2077-07-01' },
					who
				)
			]).toEqual([name, { error: 404, message: 'Campaign not found.' }]);
	}
	// A GM reaches nobody through a campaign the character is not in.
	const reach = (name: 'settle' | 'waive', who: Who) =>
		call(page.actions[name], {
			...people[who],
			params: { id: other },
			form: { characterId: grit, stamp }
		});
	expect(await reach('settle', 'outsider')).toMatchObject({ error: 404 });
	expect(await reach('waive', 'outsider')).toMatchObject(says(/no longer in/));
	expect(await nuyen()).toBe(3000);
	const login = { redirect: '/login' };
	expect(await call(page.load, { params: { id: campaign } })).toEqual(login);
	for (const action of Object.values(page.actions))
		expect(await call(action, { params: { id: campaign }, form: {} })).toEqual(login);
	const free = await seedCharacter(people.player.user, core, 'Loner');
	expect(await mine(free)).toBeNull();
	expect(await confirm(free, '')).toMatchObject(says(/no longer in the campaign/));
});

it('shows pay and lifestyles on the calendar, to their player and the GM only', async () => {
	const echo = await seedCharacter(people.outsider.user, core, 'Echo');
	await joinCampaign(db, storage, people.outsider.user, campaign, { characterId: echo });
	await approveRequest(db, storage, people.gm.user, campaign, echo);
	const at = async (who: Who, month = '') => {
		const o = { ...people[who], params: { id: campaign }, url: `/?month=${month}` };
		return ((await call(calendar.load, o)) as { calendar: CampaignCalendar }).calendar;
	};
	const seen = await at('player', '2077-07');
	expect(seen.dues).toMatchObject([
		{ kind: 'pay', character: 'Grit', next: '2077-06-01', waiting: 0, days: ['2077-07-01'] },
		{ name: 'Low', amount: 2000, next: '2077-06-01', days: ['2077-07-01'] }
	]);
	expect(await at('gm', '2077-07')).toMatchObject({ dues: seen.dues });
	// Neither other players nor admins get to know of it, or that it changed.
	const [other, admin] = [await at('outsider'), await at('admin')];
	expect([other.dues, admin.dues]).toEqual([[], []]);
	await change(grit, (doc) => (doc.lifestyles = []));
	await db.update(schema.characters).set({ version: 9 }).where(eq(schema.characters.id, grit));
	expect((await at('outsider')).stamp).toBe(other.stamp);
	expect((await at('admin')).stamp).toBe(admin.stamp);
	const after = await at('player', '2077-07');
	expect(after.stamp).not.toBe(seen.stamp);
	expect(after.dues.map((d) => d.kind)).toEqual(['pay']);
	// One that cannot be worked out does not stop the page.
	const pay = (value: unknown) =>
		db.update(schema.campaigns).set({ pay: value }).where(eq(schema.campaigns.id, campaign));
	await pay({});
	expect((await at('gm')).dues).toEqual([]);
	await pay(null);
	expect((await at('gm')).dues).toHaveLength(1);
	// Time does nothing for a character in creation.
	await db.update(schema.characters).set({ career: false }).where(eq(schema.characters.id, grit));
	expect((await at('gm')).dues).toEqual([]);
});
