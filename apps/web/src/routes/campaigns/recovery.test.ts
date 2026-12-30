// SPDX-License-Identifier: GPL-3.0-or-later
// Healing and Insomnia on the campaign's calendar: who sees them, and what recording a test changes.
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { parseCharacter, type Character } from '@chummer/engine';
import type { CampaignCalendar } from '#lib/server/campaign-calendar.ts';
import { passTime } from '#lib/server/campaign-time.ts';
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
import * as page from './[id]/calendar/+page.server.ts';

vi.mock('$app/env/private', async () => (await import('#lib/server/test-app.ts')).env);
vi.mock('$app/server', async () => (await import('#lib/server/test-app.ts')).appServer);

type Who = 'gm' | 'admin' | 'player' | 'other';
const people = {} as Record<Who, Awaited<ReturnType<typeof signedIn>>>;
const storage = new PackStorage(env.DATA_DIR);
let campaign: string;
let grit: string;

const calendar = async (who: Who) =>
	(
		(await call(page.load, { ...people[who], params: { id: campaign } })) as {
			calendar: CampaignCalendar;
		}
	).calendar;
const healing = async (who: Who = 'player') =>
	(await calendar(who)).recovery.find((r) => r.kind === 'healing');
const insomnia = async (who: Who = 'player') =>
	(await calendar(who)).recovery.find((r) => r.kind === 'insomnia');
const answer = (form: Record<string, string>, who: Who = 'player', id = campaign) =>
	call(page.actions.recovery, {
		...people[who],
		params: { id },
		form: { characterId: grit, ...form }
	});
const record = async (op: 'physical' | 'stun', form: Record<string, string>, who?: Who) =>
	answer({ op, glitch: 'none', stamp: (await healing())!.stamp, ...form }, who);
const move = async (to: string) => {
	const { today: from } = await calendar('gm');
	await passTime(db, storage, people.gm.user, campaign, { from, to });
};
const read = async () => {
	const [row] = await db
		.select({ doc: schema.characters.doc })
		.from(schema.characters)
		.where(eq(schema.characters.id, grit));
	return parseCharacter(row.doc);
};
const write = async (change: Partial<Character>) =>
	db
		.update(schema.characters)
		.set({ doc: { ...(await read()), ...change } })
		.where(eq(schema.characters.id, grit));
const says = (message: string, status = 400) => ({
	status,
	data: { message: expect.stringContaining(message) as string }
});
const ok = { ok: true };

beforeAll(async () => {
	people.gm = await signedIn('gamemaster');
	people.admin = await signedIn('boss', 'admin');
	people.player = await signedIn('player');
	people.other = await signedIn('other');
	const core = await seedRules();
	campaign = await createCampaign(db, people.gm.user, {
		...{ name: 'Seattle', description: '', visibility: 'public', rulesetId: '' }
	});
	const join = async (who: Who, name: string) => {
		const characterId = await seedCharacter(people[who].user, core, name);
		await joinCampaign(db, storage, people[who].user, campaign, { characterId });
		await approveRequest(db, storage, people.gm.user, campaign, characterId);
		return characterId;
	};
	grit = await join('player', 'Grit');
	await join('other', 'Echo');
	const { qualities } = parseCharacter({
		...(await read()),
		qualities: [{ id: 'q1', sourceId: '', name: 'Insomnia (Full)' }]
	});
	await write({ qualities, condition: { physical: 3, stun: 2, edge: 1 } });
});
afterAll(cleanup);

it('shows healing to the player and the GM only', async () => {
	expect(await healing()).toMatchObject({
		...{ character: 'Grit', physical: 3, stun: 2, since: null, days: [] }
	});
	expect(await healing('gm')).toEqual(await healing());
	for (const who of ['other', 'admin'] as const) expect((await calendar(who)).recovery).toEqual([]);
	expect(await answer({ op: 'rest' }, 'other')).toMatchObject({ error: 404 });
});

it('refuses what makes no sense', async () => {
	expect(await answer({ op: 'date', date: '2077-05-04' })).toMatchObject(says('changed', 409));
	expect(await record('stun', { hits: '1' })).toMatchObject(says('changed', 409));
	expect(await answer({ op: 'rest' })).toEqual(ok);
	expect(await answer({ op: 'rest' })).toMatchObject(says('changed', 409));
	expect(await answer({ op: 'date', date: 'soon' })).toMatchObject(says('Pick a date'));
	expect(await answer({ op: 'dance' })).toMatchObject(says('Unknown'));
	expect(await record('stun', { hits: '' })).toMatchObject(says('hits is a whole number'));
	expect(await record('stun', { glitch: 'odd' })).toMatchObject(says('how the test went'));
	expect(await record('stun', { glitch: 'critical', extra: '4' })).toMatchObject(says('1 to 3'));
	expect(await record('physical', { hits: '1' })).toMatchObject(says('changed', 409));
	expect(await answer({ op: 'slept', date: '2077-05-02' })).toMatchObject(says('earlier night'));
	const elsewhere = await createCampaign(db, people.gm.user, {
		...{ name: 'Berlin', description: '', visibility: 'public', rulesetId: '' }
	});
	expect(await answer({ op: 'stop' }, 'player', elsewhere)).toMatchObject(says('no longer in'));
});

it('follows bad and good nights', async () => {
	expect(await insomnia()).toMatchObject({ level: 'Full', waiting: true, next: '2077-05-01' });
	expect(await answer({ op: 'awake', date: '2077-05-01' })).toEqual(ok);
	expect(await answer({ op: 'slept', date: '2077-05-01' })).toMatchObject(says('already', 409));
	expect(await healing()).toMatchObject({ sleepless: true });
	expect(await record('stun', { hits: '1' })).toMatchObject(says('changed', 409));
	await move('2077-05-02');
	expect(await answer({ op: 'slept', date: '2077-05-02' }, 'gm')).toEqual(ok);
	expect((await read()).condition).toEqual({ physical: 3, stun: 2, edge: 0 });
	expect(await insomnia()).toMatchObject({
		days: [
			{ date: '2077-05-01', text: 'Slept badly' },
			{ date: '2077-05-02', text: 'Slept well' },
			{ date: '2077-05-03', text: 'Insomnia test' }
		]
	});
	expect(await answer({ op: 'forget', date: '2077-05-01' })).toEqual(ok);
	const { days } = (await insomnia())!;
	expect(days.map((d) => d.date)).toEqual(['2077-05-02', '2077-05-03']);
});

it('takes bonus dice from the player and the GM', async () => {
	const before = (await healing())!.dice.stun;
	expect(await answer({ op: 'care', dice: '3', reason: ' Street doc ' })).toEqual(ok);
	expect(await healing('gm')).toMatchObject({
		...{ care: { dice: 3, reason: 'Street doc' }, dice: { stun: before + 3 } },
		roller: { edge: { spent: 0 }, gremlins: 0 }
	});
	expect(await answer({ op: 'care', dice: '99' })).toMatchObject(says('bonus dice'));
	expect(await answer({ op: 'care', dice: '' }, 'gm')).toEqual(ok);
	expect(await healing()).toMatchObject({ care: null, dice: { stun: before } });
});

it('takes the hits off the damage, one test at a time', async () => {
	const old = (await healing())!.stamp;
	expect(await record('stun', { hits: '5' })).toEqual(ok);
	expect(await answer({ op: 'stun', glitch: 'none', hits: '1', stamp: old })).toMatchObject(
		says('changed', 409)
	);
	expect(await healing()).toMatchObject({ physical: 3, stun: 0, next: '2077-05-03' });
	await move('2077-05-04');
	expect(await healing()).toMatchObject({ waiting: true, tests: 2 });
	expect(await record('physical', { glitch: 'critical', extra: '2' }, 'gm')).toEqual(ok);
	expect(await healing()).toMatchObject({ physical: 5, next: '2077-05-05', waiting: false });
	expect(await answer({ op: 'date', date: '2077-05-04' })).toEqual(ok);
	expect(await record('physical', { hits: '9' })).toEqual(ok);
	expect(await healing()).toBeUndefined();
	expect((await read()).condition.physical).toBe(0);
	expect(await answer({ op: 'care', dice: '1' })).toMatchObject(says('changed', 409));
	const history = await db
		.select({ kind: schema.characterVersions.kind })
		.from(schema.characterVersions)
		.where(eq(schema.characterVersions.characterId, grit));
	expect(history.some((h) => h.kind === 'damage')).toBe(true);
});

it('stops resting, and needs the quality for nights', async () => {
	await write({ qualities: [], condition: { physical: 1, stun: 0, edge: 0 } });
	expect(await answer({ op: 'rest' })).toEqual(ok);
	expect(await answer({ op: 'stop' })).toEqual(ok);
	expect(await healing()).toMatchObject({ since: null });
	expect(await answer({ op: 'slept', date: '2077-05-04' })).toMatchObject(says('changed', 409));
});

it('takes off the dice that staying below the needed lifestyle costs, and says why', async () => {
	const before = (await healing())!;
	expect(before.less).toEqual([]);
	const qualities = [{ id: 'c1', sourceId: '', name: 'Creature of Comfort (High)' }];
	await write({ qualities: qualities as Character['qualities'], stayingAt: 'Low' });
	const after = (await healing())!;
	expect(after.less).toEqual([{ label: 'Creature of Comfort in Low', value: -2 }]);
	expect(after.dice.physical).toBe(Math.max(0, before.dice.physical - 2));
});
