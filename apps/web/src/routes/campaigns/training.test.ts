// SPDX-License-Identifier: GPL-3.0-or-later
// Training in a campaign: starting it, the time it takes, and what happens when it ends.
import { readFileSync } from 'node:fs';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { balances, parseCharacter } from '@chummer/engine';
import type { CampaignTime, CharacterTime } from '#lib/server/campaign-time.ts';
import { approveRequest, createCampaign, joinCampaign } from '#lib/server/campaigns.ts';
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
import * as gmPage from './[id]/gm/+page.server.ts';
import * as page from './[id]/time/+page.server.ts';
import * as edit from '../api/characters/[id]/edit/+server.ts';
import * as training from '../api/characters/[id]/training/+server.ts';
import * as sheetPage from '../characters/[id]/+page.server.ts';

vi.mock('$app/env/private', async () => (await import('#lib/server/test-app.ts')).env);
vi.mock('$app/server', async () => (await import('#lib/server/test-app.ts')).appServer);

type Who = 'gm' | 'player' | 'outsider';
const people = {} as Record<Who, Awaited<ReturnType<typeof signedIn>>>;
const storage = new PackStorage(env.DATA_DIR);
const settings = { name: 'Seattle', description: '', visibility: 'public', rulesetId: '' };
let core: string;
let campaign: string;
let grit: string;

beforeAll(async () => {
	people.gm = await signedIn('gamemaster');
	people.player = await signedIn('player');
	people.outsider = await signedIn('outsider');
	core = await seedRules();
});
afterAll(cleanup);

const rowOf = async (id = grit) => {
	const [row] = await db.select().from(schema.characters).where(eq(schema.characters.id, id));
	return { version: row.version, doc: parseCharacter(row.doc) };
};
const karma = async () => balances((await rowOf()).doc).karma;
const send = async (command: unknown) => {
	const { version } = await rowOf();
	const res = (await call(edit.POST, {
		...people.player,
		params: { id: grit },
		json: { version, commands: [command] }
	})) as Response;
	return (await res.json()) as { message?: string };
};
const earn = (amount: number) => send({ type: 'addExpense', kind: 'Karma', amount, reason: 'Run' });

beforeEach(async () => {
	await db.delete(schema.campaigns);
	campaign = await createCampaign(db, people.gm.user, settings);
	grit = await seedCharacter(people.player.user, core, 'Grit');
	await joinCampaign(db, storage, people.player.user, campaign, { characterId: grit });
	await approveRequest(db, storage, people.gm.user, campaign, grit);
	await earn(12);
});

const ask = async (json: unknown, who: Who = 'player') => {
	const res = (await call(training.POST, {
		...people[who],
		params: { id: grit },
		json
	})) as Response;
	return (await res.json()) as Record<string, unknown>;
};
const raise = (abbrev: string) => ({ type: 'improveAttribute', abbrev });
const start = (abbrev: string, who?: Who) => ask({ command: raise(abbrev), start: true }, who);
const time = async (who: Who = 'player') =>
	(
		(await call(sheetPage.load, { ...people[who], params: { id: grit } })) as {
			time: CharacterTime;
		}
	).time;
const list = async () => (await time()).training;
const change = async (
	name: string,
	op: string,
	o: { days?: string; result?: string; who?: Who } = {}
) => {
	const id = (await list()).find((t) => t.name === name)?.id ?? 'gone';
	return call(sheetPage.actions.training, {
		...people[o.who ?? 'player'],
		params: { id: grit },
		form: { trainingId: id, op, days: o.days ?? '', result: o.result ?? '' }
	});
};
const load = async (to = '') =>
	(
		(await call(page.load, {
			...people.gm,
			params: { id: campaign },
			url: to ? `/?to=${to}` : '/'
		})) as { time: CampaignTime }
	).time;
const act = (name: keyof typeof page.actions, form: Record<string, string | string[]>) =>
	call(page.actions[name], { ...people.gm, params: { id: campaign }, form });
const pass = async (to: string, include = [grit]) =>
	act('pass', { from: (await load()).today, to, shown: [grit], include });
const confirm = async (take: string[] = []) =>
	call(sheetPage.actions.settle, {
		...people.player,
		params: { id: grit },
		form: { stamp: (await time()).waiting!.stamp, take }
	});
const ok = { ok: true };
const says = (message: RegExp, status = 400) => ({
	status,
	data: { message: expect.stringMatching(message) as string }
});

it('takes its time, and is paid for and applied once confirmed', async () => {
	expect(await ask({ command: raise('STR') })).toEqual({
		name: 'Strength 2',
		karma: 10,
		days: 14,
		balance: 12,
		setAside: 0,
		test: null,
		teachable: false,
		limit: null
	});
	expect(await list()).toEqual([]);
	expect(await start('STR')).toEqual(ok);
	await pass('2077-05-08');
	expect(await list()).toMatchObject([{ name: 'Strength 2', done: 7, days: 14 }]);
	expect((await time()).waiting!.asks).toBe(false);
	expect(await karma()).toBe(12);

	// The GM sees that it ends before it does.
	expect((await load('2077-05-15')).characters[0].waiting!.finished).toMatchObject([
		{ name: 'Strength 2', short: 0 }
	]);
	await pass('2077-05-15');
	expect((await time()).waiting).toMatchObject({ asks: true });
	expect(await call(gmPage.load, { ...people.gm, params: { id: campaign } })).toMatchObject({
		screen: { dues: 1 }
	});
	expect((await rowOf()).doc.attributes.STR?.karma ?? 0).toBe(0);
	expect(await confirm()).toEqual(ok);
	expect((await rowOf()).doc.attributes.STR).toMatchObject({ karma: 1 });
	expect(await karma()).toBe(2);
	expect(await list()).toEqual([]);
	const [last] = await db
		.select()
		.from(schema.characterVersions)
		.where(eq(schema.characterVersions.kind, 'time'));
	expect(last.summary).toBe('Seattle, May 15, 2077: trained Strength 2.');
});

it('sets karma aside until the training is cancelled', async () => {
	await start('STR');
	expect(await start('AGI')).toEqual(ok);
	expect(await ask({ command: raise('REA') })).toMatchObject({ balance: 12, setAside: 20 });
	expect(await send(raise('REA'))).toMatchObject({
		message: expect.stringMatching(/20 karma is set aside/) as string
	});
	// What costs no karma goes on, and so does earning it.
	expect((await earn(1)).message).toBeUndefined();
	await change('Agility 2', 'cancel');
	expect(await send(raise('REA'))).toMatchObject({
		message: expect.stringMatching(/10 karma is set aside/) as string
	});
	await change('Strength 2', 'cancel');
	expect((await send(raise('REA'))).message).toBeUndefined();
	expect(await karma()).toBe(3);
});

it('warns when karma is short: wait for it, or go into debt', async () => {
	await start('STR');
	await start('AGI');
	await pass('2077-06-01');
	expect((await time()).waiting!.finished).toMatchObject([
		{ name: 'Strength 2', short: 0 },
		{ name: 'Agility 2', short: 8 }
	]);
	// Confirming without taking it puts it off.
	expect(await confirm()).toEqual(ok);
	expect(await karma()).toBe(2);
	expect(await list()).toMatchObject([{ name: 'Agility 2', delayed: true }]);
	expect((await time()).waiting!.asks).toBe(false);
	// It is asked about again once there is enough.
	await earn(8);
	expect((await time()).waiting).toMatchObject({ asks: true, finished: [{ short: 0 }] });
	await send({ type: 'editExpense', index: 0, amount: 11 });
	expect((await time()).waiting!.asks).toBe(false);

	const [{ id }] = await list();
	expect(await confirm([id])).toEqual(ok);
	expect(await karma()).toBe(-1);
	expect((await rowOf()).doc.attributes.AGI).toMatchObject({ karma: 1 });
	// In debt, nothing can be bought until it is earned back.
	expect((await send(raise('REA'))).message).toMatch(/Not enough karma/);
	expect((await earn(11)).message).toBeUndefined();
	expect((await send(raise('REA'))).message).toBeUndefined();
	expect(await karma()).toBe(0);
});

it('can be put off when it is the only thing that waits, and taken by the GM', async () => {
	await send({ type: 'editExpense', index: 0, amount: 1 });
	await start('STR');
	await pass('2077-05-20');
	const { version } = await rowOf();
	expect(await confirm()).toEqual(ok);
	expect((await rowOf()).version).toBe(version);
	expect((await time()).waiting!.asks).toBe(false);
	const [x] = (await load()).characters;
	const form = { characterId: grit, stamp: x.waiting!.stamp };
	expect(await act('settle', { ...form, take: [x.training[0].id] })).toMatchObject({
		done: 'Booked on the character.'
	});
	expect(await karma()).toBe(-9);
});

it('shows the GM how much karma is missing for all that is done', async () => {
	for (const abbrev of ['STR', 'AGI', 'REA']) await start(abbrev);
	await pass('2077-07-01');
	// 12 karma for three times 10: the first is paid, and the others are 18 short together.
	expect((await time()).waiting!.finished.map((f) => f.short)).toEqual([0, 8, 8]);
	expect(await call(gmPage.load, { ...people.gm, params: { id: campaign } })).toMatchObject({
		screen: { characters: [{ shortKarma: 18, shortNuyen: 0 }] }
	});
});

it('is paused, put first and given another time', async () => {
	await start('STR');
	await start('AGI', 'gm');
	expect(await change('Agility 2', 'first')).toEqual(ok);
	expect((await list()).map((t) => t.name)).toEqual(['Agility 2', 'Strength 2']);
	expect(await change('Agility 2', 'pause')).toEqual(ok);
	await pass('2077-05-04');
	expect((await list()).map((t) => t.done)).toEqual([0, 3]);
	expect(await change('Agility 2', 'resume')).toEqual(ok);
	expect(await change('Agility 2', 'days', { days: '2' })).toMatchObject(says(/The GM says/));
	expect(await change('Agility 2', 'days', { days: '2', who: 'gm' })).toEqual(ok);
	for (const days of ['', '1.5', '-1', '9999'])
		expect(await change('Agility 2', 'days', { days, who: 'gm' })).toMatchObject(
			says(/whole days/)
		);
	await pass('2077-05-07');
	expect((await list()).map((t) => t.done)).toEqual([2, 4]);
	expect(await change('Agility 2', 'dance')).toMatchObject(says(/Unknown/));
	expect(await change('Nothing', 'pause')).toMatchObject(says(/no longer in training/, 409));
});

it('waits for the GM to say how long other things take', async () => {
	await change('x', 'x');
	const lucky = await ask({ command: { type: 'learnSpell', name: 'Fireball' }, start: true });
	expect(lucky.message).toMatch('Only magicians');
	const [member] = await db.select().from(schema.campaignCharacters);
	await start('STR');
	const [body] = await list();
	await db
		.update(schema.campaignCharacters)
		.set({ training: [{ ...body, days: null }], revision: member.revision + 5 })
		.where(eq(schema.campaignCharacters.characterId, grit));
	await pass('2077-06-15');
	expect(await list()).toMatchObject([{ days: null, done: 0 }]);
	expect(await call(gmPage.load, { ...people.gm, params: { id: campaign } })).toMatchObject({
		screen: { dues: 1 }
	});
});

/** Put trainings on the character that it could not start. */
const put = async (items: Record<string, unknown>[]) => {
	const training = items.map((t, i) => ({
		...{ id: `${i}`, karma: 5, days: null, done: 0, paused: false, delayed: false },
		...t
	})) as never;
	await db.update(schema.campaignCharacters).set({ training });
};

it('takes the hits of a test for the time', async () => {
	const forms = ['Cleaner', 'Editor'].map((name) => ({
		command: { type: 'learnComplexForm', name },
		name
	}));
	await put(forms);
	for (const result of ['', '0', '1.5', '51'])
		expect(await change('Cleaner', 'test', { result })).toMatchObject(says(/whole number/));
	expect(await change('Cleaner', 'test', { result: '5' })).toEqual(ok);
	expect((await list()).map((t) => t.days)).toEqual([3, null]);
	expect(await change('Cleaner', 'test', { result: '6' })).toMatchObject(says(/Only the GM/));
	expect(await change('Cleaner', 'test', { result: '6', who: 'gm' })).toEqual(ok);
	expect((await list())[0].days).toBe(2);
	await start('STR');
	expect(await change('Strength 2', 'test', { result: '1' })).toMatchObject(says(/No test/));
});

it('limits what one downtime raises, except for the GM', async () => {
	expect(await start('STR')).toEqual(ok);
	expect(await start('STR')).toEqual(ok);
	const full = { message: expect.stringMatching(/an attribute by 2 at most/) as string };
	expect(await start('STR')).toEqual(full);
	expect(await ask({ command: raise('STR') })).toMatchObject({ limit: full.message });
	expect(await start('AGI')).toEqual(ok);
	// A cancelled one no longer counts, and finished ones still do.
	await change('Strength 3', 'cancel');
	expect(await start('STR')).toEqual(ok);
	await pass('2077-05-15');
	expect(await confirm()).toEqual(ok);
	expect((await list()).map((t) => t.name)).toEqual(['Agility 2', 'Strength 3']);
	expect(await start('STR')).toEqual(full);
	expect(await start('STR', 'gm')).toEqual(ok);
	expect(await start('STR')).toEqual(full);

	expect(await act('downtime', {})).toEqual({ done: 'A new downtime has begun.' });
	expect(await start('AGI')).toEqual(ok);
	expect(await start('AGI')).toEqual(ok);
	expect(await start('AGI')).toEqual(full);
	// Days without training begin the next one, once they have passed.
	await act('busy', { characterId: grit, from: '2077-05-20', to: '', busy: 'yes' });
	await pass('2077-05-19');
	expect(await start('AGI')).toEqual(full);
	await pass('2077-05-21');
	expect(await start('AGI')).toEqual(ok);
});

it('can have an instructor for a skill', async () => {
	const command = { type: 'improveSkill', name: 'Pistols' };
	expect(await ask({ command })).toMatchObject({ teachable: true });
	expect(await ask({ command, instructor: true, start: true })).toEqual(ok);
	expect(await list()).toMatchObject([{ instructor: true, days: 1 }]);
});

it('takes no time for Edge, also when it was in training before that', async () => {
	expect(await start('EDG')).toMatchObject({ message: 'That does not take training.' });
	await earn(3);
	const strength = { command: raise('STR'), name: 'Strength 2', karma: 10, days: 14 };
	await put([strength, { command: raise('EDG'), name: 'Edge 3', karma: 10, days: 14, done: 3 }]);
	const file = new URL('../../../drizzle/0028_training_limits.sql', import.meta.url);
	await db.execute(sql.raw(readFileSync(file, 'utf8').split('--> statement-breakpoint')[1]));
	expect(await list()).toMatchObject([strength, { name: 'Edge 3', days: 3, done: 3 }]);
	expect((await time()).waiting).toMatchObject({ asks: true, finished: [{ name: 'Edge 3' }] });
	expect(await confirm()).toEqual(ok);
	expect((await rowOf()).doc.attributes.EDG).toMatchObject({ karma: 1 });
	expect((await list()).map((t) => t.name)).toEqual(['Strength 2']);
});

it('stands still on days the GM marks, and for whom the GM leaves out', async () => {
	await start('STR');
	const busy = (from: string, to = '', o: { who?: string; busy?: string } = {}) =>
		act('busy', { characterId: o.who ?? '', from, to, busy: o.busy ?? 'yes' });
	expect(await busy('2077-05-03', '2077-05-05')).toEqual({ done: 'Days changed.' });
	expect(await busy('2077-05-08', '', { who: grit })).toEqual({ done: 'Days changed.' });
	expect(await busy('2077-05-04', '', { busy: 'no' })).toEqual({ done: 'Days changed.' });
	expect((await time()).busy).toEqual(['2077-05-03', '2077-05-05', '2077-05-08']);
	await pass('2077-05-06');
	expect(await list()).toMatchObject([{ done: 3 }]);
	expect((await time()).busy).toEqual(['2077-05-08']);
	await pass('2077-05-07', []);
	expect(await list()).toMatchObject([{ done: 3 }]);
	expect(await busy('2077-05-01')).toMatchObject(says(/already passed/));
	expect(await busy('soon')).toMatchObject(says(/first and the last/));
	expect(await busy('2077-06-02', '2077-06-01')).toMatchObject(says(/first and the last/));
	expect(await busy('2077-06-02', '2079-06-01')).toMatchObject(says(/at most/));
	expect(await busy('2077-06-02', '', { who: 'x' })).toMatchObject(says(/no longer in/));
});

it('follows the campaign settings', async () => {
	const set = (mode: string) =>
		call(campaignPage.actions.update, {
			...people.gm,
			params: { id: campaign },
			form: { ...settings, training: mode }
		});
	await start('STR');
	await start('AGI');
	const { stamp } = await time();
	expect(await set('several')).toMatchObject({ done: 'Settings saved.' });
	expect(await time()).toMatchObject({ mode: 'several' });
	expect((await time()).stamp).not.toBe(stamp);
	await pass('2077-05-05');
	expect((await list()).map((t) => t.done)).toEqual([4, 4]);
	await set('off');
	expect(await start('REA')).toMatchObject({
		message: 'Training takes no time in this campaign.'
	});
	expect(await set('never')).toMatchObject(says(/how training works/));
	const view = async (who: Who) =>
		(
			(await call(campaignPage.load, { ...people[who], params: { id: campaign } })) as {
				campaign: { training: string | null };
			}
		).campaign.training;
	expect([await view('gm'), await view('player')]).toEqual(['off', null]);
});

it('is for a finished character in a campaign, and has a limit', async () => {
	expect(await ask({ command: { type: 'buy' }, start: true })).toMatchObject({
		message: 'That does not take training.'
	});
	expect(await ask('no json')).toMatchObject({ message: 'That does not take training.' });
	expect(await start('STR', 'outsider')).toEqual({ message: 'Character not found.' });
	expect(await ask({ command: raise('STR') }, 'outsider')).toEqual({
		message: 'Character not found.'
	});
	expect(await call(training.POST, { params: { id: grit }, json: {} })).toMatchObject({
		error: 401
	});
	await start('STR');
	expect(await start('STR')).toEqual(ok);
	expect((await list()).map((t) => t.name)).toEqual(['Strength 2', 'Strength 3']);
	const [t] = await list();
	await db
		.update(schema.campaignCharacters)
		.set({ training: Array.from({ length: 30 }, (_, i) => ({ ...t, id: `${i}` })) });
	expect((await start('AGI')).message).toMatch(/can have 30/);
	await db.delete(schema.campaigns);
	expect((await start('AGI')).message).toMatch(/in a campaign/);
	expect(await ask({ command: raise('AGI') })).toMatchObject({ setAside: 0 });
});
