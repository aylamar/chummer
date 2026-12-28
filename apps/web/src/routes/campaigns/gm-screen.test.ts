// SPDX-License-Identifier: GPL-3.0-or-later
// The GM screen: what it shows and to whom, changing damage from it, and noticing changes.
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import {
	approveRequest,
	createCampaign,
	joinCampaign,
	removeFromCampaign
} from '#lib/server/campaigns.ts';
import { getCharacter } from '#lib/server/characters.ts';
import * as schema from '#lib/server/db/schema.ts';
import type { GmScreen } from '#lib/server/gm-screen.ts';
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
import * as page from './[id]/gm/+page.server.ts';
import * as version from '../api/campaigns/[id]/version/+server.ts';
import * as sheet from '../characters/[id]/+page.server.ts';
import * as characterVersion from '../api/characters/[id]/version/+server.ts';

vi.mock('$app/env/private', async () => (await import('#lib/server/test-app.ts')).env);
vi.mock('$app/server', async () => (await import('#lib/server/test-app.ts')).appServer);

type Session = Awaited<ReturnType<typeof signedIn>>;
const storage = new PackStorage(env.DATA_DIR);
let gm: Session;
let player: Session;
let admin: Session;
let core: string;
let campaign: string;
let grit: string;

const settings = { name: 'Seattle', description: '', visibility: 'public', rulesetId: '' };
const join = async (name: string, approve = true) => {
	const characterId = await seedCharacter(player.user, core, name);
	await joinCampaign(db, storage, player.user, campaign, { characterId });
	if (approve) await approveRequest(db, storage, gm.user, campaign, characterId);
	return characterId;
};

beforeAll(async () => {
	gm = await signedIn('gamemaster');
	player = await signedIn('player');
	admin = await signedIn('boss', 'admin');
	core = await seedRules();
});
afterAll(cleanup);
beforeEach(async () => {
	await db.delete(schema.campaigns);
	campaign = await createCampaign(db, gm.user, settings);
	grit = await join('Grit');
});

const screen = async (as = gm) =>
	((await call(page.load, { ...as, params: { id: campaign } })) as { screen: GmScreen }).screen;
const tap = (form: Record<string, string>, as = gm) =>
	call(page.actions.damage, {
		...as,
		params: { id: campaign },
		form: { characterId: grit, ...form }
	});
const stampOf = async (handler: unknown, id: string, as = gm) =>
	(
		(await ((await call(handler, { ...as, params: { id } })) as Response).json()) as {
			stamp: string;
		}
	).stamp;
const condition = async () => (await getCharacter(db, player.user, grit))!.doc;

it('shows everyone in the campaign, with penalties taken off', async () => {
	await join('Hopeful', false);
	await join('Ace');
	await tap({ track: 'physical', value: '3', from: '0' });
	const s = await screen();
	expect(s).toMatchObject({ name: 'Seattle', waiting: 1 });
	expect(s.characters.map((c) => c.name)).toEqual(['Ace', 'Grit']);
	const [ace, hurt] = s.characters;
	expect(hurt).toMatchObject({
		player: 'player',
		career: true,
		hasRuleset: true,
		physical: { filled: 3, boxes: 9 },
		stun: { filled: 0 },
		wounds: -1,
		astral: null
	});
	const pool = (c: typeof ace, name: string) => c.pools.find((p) => p.name === name)!.dice;
	expect(pool(hurt, 'Dodge')).toBe(pool(ace, 'Dodge')! - 1);
	expect(pool(hurt, 'Damage resistance')).toBe(pool(ace, 'Damage resistance'));
	// The test ruleset has no Perception skill.
	expect(pool(ace, 'Perception')).toBeNull();
	await setSpoilers(db, admin.user, true);
	expect(await screen(admin)).toEqual(s);
});

it('still shows a character whose ruleset is gone', async () => {
	await db.update(schema.characters).set({ rulesetId: null }).where(eq(schema.characters.id, grit));
	expect((await screen()).characters).toMatchObject([{ name: 'Grit', hasRuleset: false }]);
});

it('is for the GM and admins only', async () => {
	const gone = { error: 404, message: 'Campaign not found' };
	expect(await call(page.load, { ...player, params: { id: campaign } })).toEqual(gone);
	expect(await call(version.GET, { ...player, params: { id: campaign } })).toEqual(gone);
	expect(await tap({ track: 'stun', value: '1' }, player)).toEqual(gone);
	expect(await call(page.load, { ...gm, params: { id: 'nope' } })).toEqual(gone);
	expect(await call(page.load, { params: { id: campaign } })).toEqual({ redirect: '/login' });
	expect(await tap({ track: 'stun', value: '1' }, { headers: {} } as Session)).toEqual({
		redirect: '/login'
	});
	for (const handler of [version.GET, characterVersion.GET])
		expect(await call(handler, { params: { id: campaign } })).toMatchObject({ error: 401 });
	expect(await condition()).toMatchObject({ condition: { stun: 0 } });
});

it('adds up what the GM and the player tap at the same time', async () => {
	const onSheet = (form: Record<string, string>) =>
		call(sheet.actions.damage, { ...player, params: { id: grit }, form });
	// Both look at an unhurt character.
	await Promise.all([
		tap({ track: 'physical', value: '2', from: '0' }),
		onSheet({ track: 'physical', value: '3', from: '0' })
	]);
	expect(await condition()).toMatchObject({ condition: { physical: 5 } });
	await tap({ track: 'physical', value: '1', from: '2' });
	expect(await condition()).toMatchObject({ condition: { physical: 4 } });
	// Healing everything that was shown leaves what came since.
	await onSheet({ track: 'physical', value: '0', from: '3' });
	expect(await condition()).toMatchObject({ condition: { physical: 1 } });
	await tap({ track: 'physical', value: '0', from: '5' });
	expect(await condition()).toMatchObject({ condition: { physical: 0 } });
});

it('changes only characters in this campaign, and only what it knows', async () => {
	const own = await seedCharacter(gm.user, core, 'Private');
	const gone = {
		status: 404,
		data: { message: 'That character is no longer in the campaign.' }
	};
	expect(await tap({ characterId: own, track: 'stun', value: '1' })).toMatchObject(gone);
	expect(await tap({ track: 'karma', value: '1' })).toMatchObject({ status: 400 });
	await removeFromCampaign(db, player.user, campaign, grit);
	expect(await tap({ track: 'stun', value: '1' })).toMatchObject(gone);
});

it('has a new stamp after every change to it', async () => {
	const seen = [(await screen()).stamp];
	const changed = async () => {
		const stamp = await stampOf(version.GET, campaign);
		expect(seen).not.toContain(stamp);
		expect((await screen()).stamp).toBe(stamp);
		seen.push(stamp);
	};
	expect(await stampOf(version.GET, campaign)).toBe(seen[0]);
	const before = await stampOf(characterVersion.GET, grit, player);
	await tap({ track: 'edge', value: '1', from: '0' });
	await changed();
	expect(await stampOf(characterVersion.GET, grit, player)).not.toBe(before);
	const id = await join('Hopeful', false);
	await changed();
	await approveRequest(db, storage, gm.user, campaign, id);
	await changed();
	await removeFromCampaign(db, gm.user, campaign, id);
	expect(await stampOf(version.GET, campaign)).toBe(seen[1]);
});
