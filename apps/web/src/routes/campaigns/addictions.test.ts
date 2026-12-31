// SPDX-License-Identifier: GPL-3.0-or-later
// Addictions on the campaign's calendar: who sees and answers them, and doses taken on the sheet.
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { Character } from '@chummer/engine';
import type { CalendarAddiction, CampaignCalendar } from '#lib/server/campaign-calendar.ts';
import { passTime } from '#lib/server/campaign-time.ts';
import { approveRequest, createCampaign, joinCampaign } from '#lib/server/campaigns.ts';
import * as schema from '#lib/server/db/schema.ts';
import { editCharacter } from '#lib/server/edit.ts';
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
import { loadForEdit } from '#lib/server/edit.ts';
import { gmScreen } from '#lib/server/gm-screen.ts';
import * as page from './[id]/calendar/+page.server.ts';
import * as version from '../api/campaigns/[id]/calendar/+server.ts';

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
const seen = async (who: Who = 'player') => (await calendar(who)).addictions;
const answer = (form: Record<string, string>, who: Who = 'player') =>
	call(page.actions.addiction, {
		...people[who],
		params: { id: campaign },
		form: { characterId: grit, kind: 'craving', id: 'q1', ...form }
	});
const stamp = async (who: Who) =>
	JSON.stringify(
		await (
			(await call(version.GET, { ...people[who], params: { id: campaign } })) as Response
		).json()
	);
const move = async (to: string, leaveOut: string[] = []) => {
	const { today: from } = await calendar('gm');
	await passTime(db, storage, people.gm.user, campaign, { from, to, leaveOut });
};
const dose = async () => {
	const [{ version }] = await db
		.select({ version: schema.characters.version })
		.from(schema.characters)
		.where(eq(schema.characters.id, grit));
	return editCharacter(db, storage, people.player.user, grit, {
		version,
		commands: [{ type: 'useDose', id: 'd1' }]
	});
};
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
	const [{ doc }] = await db
		.select({ doc: schema.characters.doc })
		.from(schema.characters)
		.where(eq(schema.characters.id, grit));
	const item = { sourceId: '', grade: 'Standard' };
	await db
		.update(schema.characters)
		.set({
			doc: {
				...(doc as Character),
				qualities: [{ id: 'q1', sourceId: '', name: 'Addiction (Severe)', extra: 'Cram' }],
				drugs: [{ ...item, id: 'd1', name: 'Cram', qty: 5, components: [] }]
			}
		})
		.where(eq(schema.characters.id, grit));
});
afterAll(cleanup);

it('shows cravings to the player and the GM, who answer them', async () => {
	const [craving] = await seen();
	expect(craving).toMatchObject({
		...{ character: 'Grit', level: 'Severe', substance: 'Cram', next: '2077-05-08' },
		days: ['2077-05-08', '2077-05-15', '2077-05-22', '2077-05-29', '2077-06-05']
	});
	expect(await seen('gm')).toEqual([craving]);
	for (const who of ['other', 'admin'] as const) expect(await seen(who)).toEqual([]);

	await move('2077-05-10');
	expect(await seen()).toMatchObject([{ next: '2077-05-08', waiting: true }]);
	const before = { player: await stamp('player'), other: await stamp('other') };
	expect(await answer({ op: 'resisted' })).toEqual(ok);
	expect(await seen()).toMatchObject([{ next: '2077-05-17', waiting: false }]);
	expect(await stamp('player')).not.toBe(before.player);
	// Another player cannot even tell that something changed.
	expect(await stamp('other')).toBe(before.other);
	expect(await answer({ op: 'withdrawal' }, 'gm')).toEqual(ok);
	expect(await seen()).toMatchObject([{ withdrawal: '2077-05-10', days: [] }]);
	const social = { label: 'Severe Cram addiction', kind: 'Social', value: -2 };
	const lost = [{ label: 'Cram withdrawal', kind: 'Mental', value: -4 }, social];
	const editor = () => loadForEdit(db, storage, people.player.user, grit);
	expect((await editor()).sheet.testPenalties).toEqual(lost);
	const screen = await gmScreen(db, storage, people.gm.user, campaign);
	const row = screen!.characters.find((c) => c.id === grit)!;
	expect(row.penalties).toEqual(lost);
	expect(row.pools.find((p) => p.name === 'Memory')!.formulas![0].parts).toContainEqual({
		label: 'Cram withdrawal',
		value: -4
	});
	// A dose ends withdrawal, and what the save answers with already shows it.
	expect((await dose()).sheet.testPenalties).toEqual([social]);
	expect((await editor()).sheet.testPenalties).toEqual([social]);
	expect(await answer({ op: 'withdrawal' }, 'gm')).toEqual(ok);
	expect(await answer({ op: 'fix' })).toEqual(ok);
	expect(await answer({ op: 'date', date: '2077-05-20' }, 'gm')).toEqual(ok);
	expect(await seen()).toMatchObject([
		{ kind: 'craving', next: '2077-05-20', clean: '2077-05-10' },
		{ kind: 'drug', name: 'Cram', next: '2077-06-28', off: '2077-05-31' }
	]);
});

it('refuses others and what makes no sense', async () => {
	const says = (message: string, status = 400) => ({
		status,
		data: { message: expect.stringContaining(message) as string }
	});
	expect(await answer({ op: 'fix' }, 'other')).toMatchObject({ error: 404 });
	expect(await answer({ op: 'fix', id: 'gone' })).toMatchObject(says('no longer', 409));
	expect(await answer({ op: 'done', kind: 'drug', id: 'Jazz' })).toMatchObject(
		says('no longer', 409)
	);
	expect(await answer({ op: 'date', date: 'soon' })).toMatchObject(says('Pick a date'));
	expect(await answer({ op: 'dance' })).toMatchObject(says('Unknown'));
	expect(await answer({ op: 'dance', kind: 'drug', id: 'Cram' })).toMatchObject(says('Unknown'));
	const elsewhere = await createCampaign(db, people.gm.user, {
		...{ name: 'Berlin', description: '', visibility: 'public', rulesetId: '' }
	});
	expect(
		await call(page.actions.addiction, {
			...people.player,
			params: { id: elsewhere },
			form: { characterId: grit, kind: 'craving', id: 'q1', op: 'fix' }
		})
	).toMatchObject(says('no longer in the campaign'));
});

it('counts doses from the sheet up to the Addiction Test', async () => {
	const drug = async () =>
		(await seen()).find((a): a is CalendarAddiction & { kind: 'drug' } => a.kind === 'drug');
	const use = (op: string) => answer({ op, kind: 'drug', id: 'Cram' });
	expect(await use('done')).toEqual(ok);
	expect(await drug()).toBeUndefined();
	await move('2077-05-12');
	await dose();
	expect(await seen()).toMatchObject([
		{ next: '2077-05-19', clean: '2077-05-12' },
		{ next: '2077-06-30', last: '2077-05-12', threshold: 3 }
	]);
	await move('2077-05-20');
	expect(await drug()).toMatchObject({ threshold: 2 });
	expect(await use('taken')).toEqual(ok);
	expect(await drug()).toMatchObject({ threshold: 3, last: '2077-05-20', next: '2077-06-30' });
	// Left out of the time, nothing of it passes.
	await move('2077-05-30', [grit]);
	expect(await drug()).toMatchObject({ threshold: 3, last: '2077-05-30', next: '2077-07-10' });
	await move('2077-07-01');
	expect(await drug()).toBeUndefined();
});

it('counts a drug that is carried as gear, and nothing else that is used up', async () => {
	const where = eq(schema.characters.id, grit);
	const [{ doc, version }] = await db.select().from(schema.characters).where(where);
	const gear = ['Cram', 'Medkit Supplies'].map((name, i) => ({
		...{ id: `g${i}`, sourceId: '', name, qty: 5, rating: 0, equipped: true, children: [] }
	})) as unknown as Character['gear'];
	await db
		.update(schema.characters)
		.set({ doc: Object.assign({}, doc, { gear }) })
		.where(where);
	const drugs = async () => (await seen()).filter((a) => a.kind === 'drug');
	const use = (id: string, version: number) =>
		editCharacter(db, storage, people.player.user, grit, {
			version,
			commands: [{ type: 'useGear', id }]
		});
	await use('g1', version);
	expect(await drugs()).toEqual([]);
	await use('g0', version + 1);
	expect(await drugs()).toMatchObject([{ last: '2077-07-01' }]);
});

it('counts no doses outside a campaign', async () => {
	await db.delete(schema.campaignCharacters).where(eq(schema.campaignCharacters.characterId, grit));
	await dose();
	expect(await calendar('gm')).toMatchObject({ addictions: [] });
});
