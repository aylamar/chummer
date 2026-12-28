// SPDX-License-Identifier: GPL-3.0-or-later
// Catching up after going back to an earlier version: what the campaign booked since then waits to
// be confirmed again, and is never booked twice.
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { balances, parseCharacter } from '@chummer/engine';
import type { CampaignTime, CharacterTime } from '#lib/server/campaign-time.ts';
import {
	approveRequest,
	createCampaign,
	joinCampaign,
	removeFromCampaign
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
import * as gmPage from './[id]/gm/+page.server.ts';
import * as page from './[id]/time/+page.server.ts';
import * as edit from '../api/characters/[id]/edit/+server.ts';
import * as history from '../api/characters/[id]/history/[version]/+server.ts';
import * as training from '../api/characters/[id]/training/+server.ts';
import * as sheetPage from '../characters/[id]/+page.server.ts';

vi.mock('$app/env/private', async () => (await import('#lib/server/test-app.ts')).env);
vi.mock('$app/server', async () => (await import('#lib/server/test-app.ts')).appServer);

type Session = Awaited<ReturnType<typeof signedIn>>;
const storage = new PackStorage(env.DATA_DIR);
const settings = { name: 'Seattle', description: '', visibility: 'public', rulesetId: '' };
const ok = { ok: true };
let gm: Session;
let player: Session;
let core: string;
let campaign: string;
let grit: string;

const row = async () => {
	const [r] = await db.select().from(schema.characters).where(eq(schema.characters.id, grit));
	return { version: r.version, doc: parseCharacter(r.doc) };
};
const enter = async () => {
	await joinCampaign(db, storage, player.user, campaign, { characterId: grit });
	await approveRequest(db, storage, gm.user, campaign, grit);
};
beforeAll(async () => {
	gm = await signedIn('gamemaster');
	player = await signedIn('player');
	core = await seedRules();
});
afterAll(cleanup);
beforeEach(async () => {
	await db.delete(schema.campaigns);
	campaign = await createCampaign(db, gm.user, settings);
	grit = await seedCharacter(player.user, core, 'Grit');
	const { doc } = await row();
	const start = { date: '2077-04-01T00:00:00', reason: 'Start' };
	const low = { id: 'low', name: 'Low', baseLifestyle: 'Low', months: 1 };
	await db
		.update(schema.characters)
		.set({
			doc: parseCharacter({
				...doc,
				expenses: [
					{ ...start, amount: 5000, type: 'Nuyen' },
					{ ...start, amount: 12, type: 'Karma' }
				],
				qualities: [{ id: 'job', name: 'Day Job (20 hrs)' }],
				lifestyles: [low]
			})
		})
		.where(eq(schema.characters.id, grit));
	await enter();
	// Something to have a version from before time passes.
	await send({ type: 'addExpense', kind: 'Nuyen', amount: 1, reason: 'Found' });
});

const send = async (command: unknown) => {
	const { version } = await row();
	const json = { version, commands: [command] };
	const res = await call(edit.POST, { ...player, params: { id: grit }, json });
	return (await (res as Response).json()) as { message?: string };
};
const restore = async (version: number, as = player) => {
	const json = { version: (await row()).version };
	const params = { id: grit, version: String(version) };
	const res = (await call(history.POST, { ...as, params, json })) as Response;
	expect([res.status, res.ok ? '' : await res.text()]).toEqual([200, '']);
};
const time = async () =>
	((await call(sheetPage.load, { ...player, params: { id: grit } })) as { time: CharacterTime })
		.time;
const confirm = async (take: string[] = []) =>
	call(sheetPage.actions.settle, {
		...player,
		params: { id: grit },
		form: { stamp: (await time()).waiting!.stamp, take }
	});
const train = (abbrev: string) =>
	call(training.POST, {
		...player,
		params: { id: grit },
		json: { command: { type: 'improveAttribute', abbrev }, start: true }
	});
const load = async () =>
	((await call(page.load, { ...gm, params: { id: campaign } })) as { time: CampaignTime }).time;
const act = (name: keyof typeof page.actions, form: Record<string, string | string[]>) =>
	call(page.actions[name], { ...gm, params: { id: campaign }, form });
const pass = async (to: string) =>
	act('pass', { from: (await load()).today, to, shown: [grit], include: [grit] });
const award = (karma: string, nuyen: string, reason: string) =>
	call(gmPage.actions.award, {
		...gm,
		params: { id: campaign },
		form: { reason, give: grit, [`karma:${grit}`]: karma, [`nuyen:${grit}`]: nuyen }
	});
const money = async () => balances((await row()).doc);

it('offers what was booked since then again, in one go', async () => {
	const { version: early } = await row();
	await train('STR');
	await pass('2077-06-01');
	expect(await confirm()).toEqual(ok);
	await award('5', '8000', 'Docks');
	const { doc: settled } = await row();
	const after = await money();
	expect(after).toMatchObject({ karma: 12 - 10 + 5, nuyen: 5001 + 2500 - 2000 + 8000 });

	await restore(early);
	expect(await money()).toMatchObject({ karma: 12, nuyen: 5001 });
	const { waiting, training: list } = await time();
	expect(waiting).toMatchObject({
		asks: true,
		awards: [{ reason: 'Docks', karma: 5, nuyen: 8000, date: '2077-05-01' }].map((a) => ({
			...a,
			date: '2077-06-01'
		})),
		dues: { pay: { months: ['2077-05'], total: 2500 }, balance: 5001, after: after.nuyen },
		finished: [{ name: 'Strength 2', short: 0 }]
	});
	expect(list).toMatchObject([{ name: 'Strength 2', done: 14 }]);
	expect(await call(gmPage.load, { ...gm, params: { id: campaign } })).toMatchObject({
		screen: { dues: 1 }
	});

	expect(await confirm()).toEqual(ok);
	expect(await money()).toEqual(after);
	const { doc } = await row();
	expect(doc.attributes).toEqual(settled.attributes);
	expect(doc.lifestyles).toEqual(settled.lifestyles);
	expect(doc.expenses.find((e) => e.reason === 'Docks')?.date).toBe('2077-06-01T00:00:00');
	expect((await time()).waiting).toMatchObject({ asks: false, awards: [], finished: [] });
	expect((await time()).training).toEqual([]);
});

it('never books anything twice, however often the player goes back and forth', async () => {
	const { version: early } = await row();
	await train('STR');
	await pass('2077-06-01');
	await confirm();
	await award('5', '', 'Docks');
	const { version: settled } = await row();
	const after = await money();
	const nothing = { asks: false, awards: [], dues: { pay: null }, finished: [] };

	// Back, and forward again without confirming.
	await restore(early);
	await restore(settled);
	expect((await time()).waiting).toMatchObject(nothing);
	expect(await money()).toEqual(after);

	// Back, confirmed, and then to the first time it was booked.
	await restore(early);
	await confirm();
	const { version: again } = await row();
	await restore(settled);
	expect((await time()).waiting).toMatchObject(nothing);
	// The version where it was booked the second time has it all as well.
	await restore(again);
	expect((await time()).waiting).toMatchObject(nothing);
	expect(await money()).toEqual(after);

	// Before either: everything once.
	await restore(early);
	expect((await time()).waiting).toMatchObject({
		awards: [{ reason: 'Docks' }],
		dues: { pay: { months: ['2077-05'] } },
		finished: [{ name: 'Strength 2' }]
	});
	// A second time back changes nothing about that.
	await restore(early);
	const { waiting } = await time();
	expect([waiting!.awards.length, waiting!.finished.length]).toEqual([1, 1]);
	await confirm();
	expect(await money()).toEqual(after);
});

it('takes back only what came later, and keeps what already waited', async () => {
	await pass('2077-06-01');
	await confirm();
	const { version: june } = await row();
	await award('3', '', 'First');
	await pass('2077-07-01');
	await confirm();
	await award('4', '', 'Second');
	await train('STR');
	await pass('2077-08-01');
	// July's pay and the training wait already. Going back adds June's pay.
	await restore(june);
	expect((await time()).waiting).toMatchObject({
		awards: [{ reason: 'First' }, { reason: 'Second' }],
		dues: { pay: { months: ['2077-06', '2077-07'] }, lifestyles: [{ due: 2 }] },
		finished: [{ name: 'Strength 2' }]
	});
});

it('lets regretted training go, and the GM clear or book the rest', async () => {
	const { version: early } = await row();
	await train('STR');
	await pass('2077-05-20');
	await confirm();
	await award('5', '', 'Docks');
	const { version: settled } = await row();
	await restore(early);
	const [{ id }] = (await time()).training;
	await call(sheetPage.actions.training, {
		...player,
		params: { id: grit },
		form: { trainingId: id, op: 'cancel' }
	});
	expect((await time()).waiting).toMatchObject({ awards: [{ karma: 5 }], finished: [] });
	await act('waive', { characterId: grit });
	expect((await time()).waiting).toMatchObject({ asks: false, awards: [] });

	// What was let go stays that way, until the player returns to where they had it.
	await restore(early);
	expect((await time()).waiting!.asks).toBe(false);
	await restore(settled);
	await restore(early);
	const [x] = (await load()).characters;
	expect(x.waiting).toMatchObject({ awards: [{ karma: 5 }], finished: [{ short: 0 }] });
	expect(await act('settle', { characterId: grit, stamp: x.waiting!.stamp })).toHaveProperty(
		'done'
	);
	expect(await money()).toMatchObject({ karma: 12 + 5 - 10 });
});

it('pays for training with the karma that comes back', async () => {
	const { version: early } = await row();
	await award('10', '', 'Docks');
	await train('STR');
	await train('AGI');
	await pass('2077-05-30');
	await confirm();
	expect(await money()).toMatchObject({ karma: 2 });
	await restore(early);
	expect((await time()).waiting!.finished).toMatchObject([
		{ name: 'Strength 2', short: 0 },
		{ name: 'Agility 2', short: 0 }
	]);
	await confirm();
	expect(await money()).toMatchObject({ karma: 2 });
});

it('is over when the character leaves the campaign', async () => {
	const { version: early } = await row();
	await award('5', '', 'Docks');
	await removeFromCampaign(db, player.user, campaign, grit);
	expect(await db.select().from(schema.campaignBookings)).toEqual([]);
	await restore(early);
	await enter();
	expect((await time()).waiting).toMatchObject({ asks: false, awards: [] });
});
