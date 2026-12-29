// SPDX-License-Identifier: GPL-3.0-or-later
// The GM giving karma and nuyen to several characters at once.
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { balances, parseCharacter } from '@chummer/engine';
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
import * as gmPage from './[id]/gm/+page.server.ts';

vi.mock('$app/env/private', async () => (await import('#lib/server/test-app.ts')).env);
vi.mock('$app/server', async () => (await import('#lib/server/test-app.ts')).appServer);

type Session = Awaited<ReturnType<typeof signedIn>>;
const storage = new PackStorage(env.DATA_DIR);
const settings = { name: 'Seattle', description: '', visibility: 'public', rulesetId: '' };
let gm: Session;
let player: Session;
let core: string;
let campaign: string;
let grit: string;
let ace: string;

const join = async (name: string, approve = true) => {
	const characterId = await seedCharacter(player.user, core, name);
	await joinCampaign(db, storage, player.user, campaign, { characterId });
	if (approve) await approveRequest(db, storage, gm.user, campaign, characterId);
	return characterId;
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
	[grit, ace] = [await join('Grit'), await join('Ace')];
});

const give = (amounts: Record<string, [string, string]>, reason = 'Docks', as = gm) =>
	call(gmPage.actions.award, {
		...as,
		params: { id: campaign },
		form: {
			reason,
			give: Object.keys(amounts),
			...Object.fromEntries(
				Object.entries(amounts).flatMap(([id, [karma, nuyen]]) => [
					[`karma:${id}`, karma],
					[`nuyen:${id}`, nuyen]
				])
			)
		}
	});
const docOf = async (id: string) => {
	const [row] = await db.select().from(schema.characters).where(eq(schema.characters.id, id));
	return parseCharacter(row.doc);
};
const logs = async () => [(await docOf(grit)).expenses, (await docOf(ace)).expenses];
const says = (message: RegExp, status = 400) => ({
	status,
	data: { message: expect.stringMatching(message) as string }
});

it('goes into the log of each character, with the day it is in the campaign', async () => {
	const before = await docOf(grit);
	expect(await give({ [grit]: ['7', '12500'], [ace]: ['5', ''] })).toEqual({
		done: 'Given to 2 characters.'
	});
	const doc = await docOf(grit);
	expect(doc.expenses.slice(before.expenses.length)).toMatchObject([
		{ type: 'Karma', amount: 7, reason: 'Docks', refund: false },
		{ type: 'Nuyen', amount: 12_500, reason: 'Docks', date: '2077-05-01T00:00:00' }
	]);
	expect(balances(doc).karma).toBe(balances(before).karma + 7);
	expect((await docOf(ace)).expenses.at(-1)).toMatchObject({ type: 'Karma', amount: 5 });
	const v = schema.characterVersions;
	const [saved] = await db
		.select()
		.from(v)
		.where(and(eq(v.characterId, grit), eq(v.kind, 'award')));
	expect(saved).toMatchObject({
		summary: 'Got 7 karma and 12,500¥: Docks',
		actorId: gm.user.id
	});
	// Someone who gets nothing is not changed.
	expect(await give({ [grit]: ['0', ''], [ace]: ['', '0.5'] })).toEqual({
		done: 'Given to 1 character.'
	});
	expect((await docOf(grit)).expenses).toEqual(doc.expenses);
});

it('refuses what makes no sense, and then gives nobody anything', async () => {
	const before = await logs();
	expect(await give({ [grit]: ['5', ''] }, ' ')).toMatchObject(says(/what it is for/));
	expect(await give({})).toMatchObject(says(/at least one/));
	expect(await give({ [grit]: ['5', ''] }, 'x'.repeat(201))).toMatchObject(says(/200 characters/));
	expect(await give({ [grit]: ['', '0'] })).toMatchObject(says(/at least one/));
	for (const karma of ['1.5', '-1', '1001', 'x'])
		expect(await give({ [grit]: [karma, ''] })).toMatchObject(says(/whole karma from 0 to 1,000/));
	expect(await give({ [grit]: ['', '1e9'] })).toMatchObject(says(/nuyen from 0 to 100,000,000/));

	const gone = says(/no longer in the campaign/, 409);
	const pending = await join('Hopeful', false);
	expect(await give({ [grit]: ['5', ''], [pending]: ['5', ''] })).toMatchObject(gone);
	const own = await seedCharacter(gm.user, core, 'Elsewhere');
	expect(await give({ [grit]: ['5', ''], [own]: ['5', ''] })).toMatchObject(gone);
	await db.update(schema.characters).set({ career: false }).where(eq(schema.characters.id, ace));
	expect(await give({ [grit]: ['5', ''], [ace]: ['5', ''] })).toMatchObject(gone);
	expect(await logs()).toEqual(before);
});

it('gives nobody anything when one character cannot be saved', async () => {
	const before = await logs();
	const quota = env.STORAGE_QUOTA_MB;
	env.STORAGE_QUOTA_MB = 0.000001;
	try {
		expect(await give({ [grit]: ['5', ''], [ace]: ['5', ''] })).toMatchObject(
			says(/^Nothing was given, because of (Grit|Ace): .*storage is full/)
		);
	} finally {
		env.STORAGE_QUOTA_MB = quota;
	}
	expect(await logs()).toEqual(before);
});

it('counts both when it is given twice at the same time', async () => {
	const before = balances(await docOf(grit)).karma;
	const both = { [grit]: ['5', ''], [ace]: ['5', ''] } as Record<string, [string, string]>;
	await Promise.all([give(both, 'One'), give(both, 'Two')]);
	expect(balances(await docOf(grit)).karma).toBe(before + 10);
});

it('is for the GM and admins', async () => {
	const before = await logs();
	expect(await give({ [grit]: ['5', ''] }, 'Mine', player)).toEqual({
		error: 404,
		message: 'Campaign not found.'
	});
	expect(await give({ [grit]: ['5', ''] }, 'x', {} as Session)).toEqual({ redirect: '/login' });
	expect(await logs()).toEqual(before);
	const admin = await signedIn('boss', 'admin');
	expect(await give({ [grit]: ['5', ''] }, 'Bonus', admin)).toHaveProperty('done');
});
