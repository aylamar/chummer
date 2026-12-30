// SPDX-License-Identifier: GPL-3.0-or-later
// Who sees the Overwatch Score of a character and may count it: the GM, and a player only with the
// Baby Monitor program.
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { parseCharacter } from '@chummer/engine';
import { approveRequest, createCampaign, joinCampaign } from '#lib/server/campaigns.ts';
import * as schema from '#lib/server/db/schema.ts';
import type { GmScreen } from '#lib/server/gm-screen.ts';
import { PackStorage } from '#lib/server/rules/storage.ts';
import { createShare } from '#lib/server/sheets.ts';
import { setSpoilers } from '#lib/server/spoilers.ts';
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
import * as campaignVersion from '../api/campaigns/[id]/version/+server.ts';
import * as version from '../api/characters/[id]/version/+server.ts';
import * as sheet from '../characters/[id]/+page.server.ts';
import * as share from '../share/[token]/+page.server.ts';

vi.mock('$app/env/private', async () => (await import('#lib/server/test-app.ts')).env);
vi.mock('$app/server', async () => (await import('#lib/server/test-app.ts')).appServer);

type Session = Awaited<ReturnType<typeof signedIn>>;
const storage = new PackStorage(env.DATA_DIR);
let gm: Session;
let player: Session;
let admin: Session;
let core: string;
let campaign: string;
let id: string;

beforeAll(async () => {
	gm = await signedIn('gamemaster');
	player = await signedIn('player');
	admin = await signedIn('boss', 'admin');
	core = await seedRules();
});
afterAll(cleanup);
beforeEach(async () => {
	await db.delete(schema.campaigns);
	const settings = { name: 'Seattle', description: '', visibility: 'public', rulesetId: '' };
	campaign = await createCampaign(db, gm.user, settings);
	id = await seedCharacter(player.user, core, 'Grit');
	await equip();
});

/** Give the character a commlink with these programs. */
async function equip(...programs: { name: string; equipped?: boolean }[]) {
	const [row] = await db.select().from(schema.characters).where(eq(schema.characters.id, id));
	const doc = parseCharacter({
		...(row.doc as object),
		gear: [
			{
				...{ id: 'link', sourceId: '', name: 'Link', category: 'Commlinks' },
				snapshot: { n: 'gear', c: [{ n: 'canformpersona', t: 'Self' }] },
				children: programs.map((p, i) => ({ id: `p${i}`, sourceId: '', ...p }))
			}
		]
	});
	await db.update(schema.characters).set({ doc }).where(eq(schema.characters.id, id));
}
const join = async () => {
	await joinCampaign(db, storage, player.user, campaign, { characterId: id });
	await approveRequest(db, storage, gm.user, campaign, id);
};
const shown = async (as: Session) =>
	((await call(sheet.load, { ...as, params: { id } })) as { overwatch: number | null }).overwatch;
const tap = (as: Session, value: number, from: number) =>
	call(sheet.actions.damage, {
		...as,
		params: { id },
		form: { track: 'overwatch', value: String(value), from: String(from) }
	});
const json = async (response: unknown) =>
	((await (response as Response).json()) as { stamp: string }).stamp;
const stamp = async (as: Session) =>
	json(await call(version.GET, { ...as, params: { id }, url: '/?sheet' }));
const campaignStamp = async () =>
	json(await call(campaignVersion.GET, { ...gm, params: { id: campaign } }));
const screen = async (as: Session) =>
	((await call(gmPage.load, { ...as, params: { id: campaign } })) as { screen: GmScreen }).screen
		.characters[0].overwatch;

it('is counted by the player outside a campaign, and adds up', async () => {
	expect(await shown(player)).toBe(0);
	const before = await stamp(player);
	expect(await tap(player, 12, 0)).toEqual({ ok: true });
	// Two taps by people looking at 12.
	await tap(player, 15, 12);
	await tap(player, 13, 12);
	expect(await shown(player)).toBe(16);
	expect(await stamp(player)).not.toBe(before);
	await tap(player, 99, 0);
	expect(await shown(player)).toBe(99);
	await tap(player, 0, 99);
	await tap(player, 0, 1);
	expect(await shown(player)).toBe(0);
	expect(await tap(player, 1.5, 0)).toMatchObject({ status: 400 });
	expect(await tap(player, 500, 0)).toMatchObject({ status: 400 });
	expect(await tap(gm, 5, 0)).toMatchObject({ error: 404 });
});

it('is kept from the player in a campaign, and never saved with the character', async () => {
	await join();
	const seen = await stamp(player);
	const watched = await campaignStamp();
	const add = (as: Session) =>
		call(gmPage.actions.damage, {
			...as,
			params: { id: campaign },
			form: { characterId: id, track: 'overwatch', value: '7', from: '0' }
		});
	expect(await add(gm)).toEqual({ ok: true });
	expect(await shown(gm)).toBe(7);
	expect(await screen(gm)).toBe(7);
	expect(await campaignStamp()).not.toBe(watched);

	expect(await shown(player)).toBeNull();
	// Nor can they change it, or notice that it changed.
	expect(await tap(player, 1, 0)).toMatchObject({ status: 400 });
	expect(await add(player)).toMatchObject({ error: 404 });
	expect(await stamp(player)).toBe(seen);
	const versions = await db
		.select()
		.from(schema.characterVersions)
		.where(eq(schema.characterVersions.characterId, id));
	expect(versions).toHaveLength(1);
	expect(JSON.stringify(await call(sheet.load, { ...player, params: { id } }))).toContain(
		'"overwatch":null'
	);

	// An admin may be a player too, until they ask for spoilers.
	expect(await shown(admin)).toBeNull();
	expect(await screen(admin)).toBeNull();
	await setSpoilers(db, admin.user, true);
	expect(await shown(admin)).toBe(7);
	await setSpoilers(db, admin.user, false);
});

it('is shown to a player whose character runs Baby Monitor, but not by a share link', async () => {
	await join();
	await tap(gm, 9, 0);
	await equip({ name: 'Baby Monitor', equipped: false });
	expect(await shown(player)).toBeNull();
	await equip({ name: 'Baby Monitor' });
	expect(await shown(player)).toBe(9);
	expect(await tap(player, 11, 9)).toEqual({ ok: true });
	expect(await shown(gm)).toBe(11);
	const link = (await createShare(db, player.user, id))!;
	const visitor = await call(share.load, { params: { token: link.token } });
	expect(visitor).toMatchObject({ character: { name: 'Grit' } });
	expect(JSON.stringify(visitor)).not.toMatch(/"overwatch":\d/);
});
