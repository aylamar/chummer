// SPDX-License-Identifier: GPL-3.0-or-later
// The turn order as players see it: what it shows, that it never gives away a hidden fighter, and
// that admins get what is hidden only when they ask for it.
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import type { CombatView } from '#lib/server/campaign-combat.ts';
import type { TurnOrder, Turns } from '#lib/server/campaign-turns.ts';
import { approveRequest, createCampaign, joinCampaign } from '#lib/server/campaigns.ts';
import * as schema from '#lib/server/db/schema.ts';
import type { GmScreen } from '#lib/server/gm-screen.ts';
import { PackStorage } from '#lib/server/rules/storage.ts';
import {
	call,
	cleanup,
	db,
	env,
	seedCharacter,
	seedRules,
	signedIn,
	type CallOptions
} from '#lib/server/test-app.ts';
import * as campaignPage from './[id]/+page.server.ts';
import * as gmPage from './[id]/gm/+page.server.ts';
import * as accountPage from '../account/+page.server.ts';
import * as adminCharacters from '../admin/characters/+page.server.ts';
import * as charactersPage from '../characters/+page.server.ts';
import * as sheetPage from '../characters/[id]/+page.server.ts';
import * as versionApi from '../api/campaigns/[id]/version/+server.ts';
import * as turnsApi from '../api/campaigns/[id]/turns/+server.ts';

vi.mock('$app/env/private', async () => (await import('#lib/server/test-app.ts')).env);
vi.mock('$app/server', async () => (await import('#lib/server/test-app.ts')).appServer);

type Session = Awaited<ReturnType<typeof signedIn>>;
const storage = new PackStorage(env.DATA_DIR);
let gm: Session;
let player: Session;
let friend: Session;
let admin: Session;
let core: string;
let campaign: string;
let grit: string;
let ace: string;

const join = async (as: Session, name: string, approve = true) => {
	const characterId = await seedCharacter(as.user, core, name);
	await joinCampaign(db, storage, as.user, campaign, { characterId });
	if (approve) await approveRequest(db, storage, gm.user, campaign, characterId);
	return characterId;
};

beforeAll(async () => {
	gm = await signedIn('gamemaster');
	player = await signedIn('player');
	friend = await signedIn('friend');
	admin = await signedIn('boss', 'admin');
	core = await seedRules();
});
afterAll(cleanup);
beforeEach(async () => {
	await db.delete(schema.campaigns);
	campaign = await createCampaign(db, gm.user, {
		name: 'Seattle',
		description: '',
		visibility: 'public',
		rulesetId: ''
	});
	grit = await join(player, 'Grit');
	ace = await join(friend, 'Ace');
});

const act = async (action: keyof typeof gmPage.actions, form: CallOptions['form'] = {}) => {
	const result = await call(gmPage.actions[action], { ...gm, params: { id: campaign }, form });
	expect(result, action).not.toHaveProperty('status');
	expect(result, action).not.toHaveProperty('error');
};
const gmData = async (as = gm) =>
	(await call(gmPage.load, { ...as, params: { id: campaign } })) as {
		screen: GmScreen;
		turns: Turns | null;
	};
const combat = async (): Promise<CombatView> => (await gmData()).screen.combat!;
const idOf = async (name: string) =>
	(await combat()).fighters.find((f) => f.name === name)?.id ?? '';
const score = async (name: string, to: number) =>
	act('score', { id: await idOf(name), score: String(to) });
const next = async () => act('next', { at: (await combat()).at });
const back = async () => act('undo', { at: (await combat()).at });
const npc = async (name: string) => {
	await act('npcQuick', {
		name,
		copies: '1',
		'number:initiative': '9',
		'number:dice': '1',
		'number:physical': '10'
	});
	return (await gmData()).screen.npcs.find((n) => n.name === name)!.id;
};

const seenBy = async (as: Session) =>
	((await call(campaignPage.load, { ...as, params: { id: campaign } })) as { turns: Turns | null })
		.turns;
const order = async () => (await seenBy(player))!.order as TurnOrder;
const stamp = async (as = player) => {
	const res = await call(turnsApi.GET, { ...as, params: { id: campaign } });
	return res instanceof Response ? ((await res.json()) as { stamp: string }).stamp : res;
};
/** The order in a line: the turn, the pass, and everyone with `>` for acting and `x` for acted. */
const line = async () => {
	const o = await order();
	return [
		`${o.turn}.${o.pass}`,
		...o.fighters.map(
			(f) => `${f.acting ? '>' : f.acted ? 'x' : ''}${f.name}${f.score === null ? '' : f.score}`
		),
		`(${o.next})`
	].join(' ');
};

it('shows players the order, whose go it is and who is next', async () => {
	expect((await seenBy(player))!.order).toBeNull();
	await act('startCombat', { fighter: [grit, ace] });
	expect(await order()).toMatchObject({ turn: 1, pass: 0, next: null });
	await score('Grit', 12);
	await score('Ace', 21);
	expect(await line()).toBe('1.0 Ace21 Grit12 (Ace)');
	await next();
	expect(await line()).toBe('1.1 >Ace21 Grit12 (Grit)');
	await next();
	expect(await line()).toBe('1.1 xAce21 >Grit12 (Ace)');
	await next();
	expect(await line()).toBe('1.2 >Ace11 Grit2 (Grit)');
	expect((await order()).fighters.map((f) => f.mine)).toEqual([false, true]);
	expect((await seenBy(friend))!.order!.fighters.map((f) => f.mine)).toEqual([true, false]);
	await act('seize', { id: await idOf('Grit'), seized: 'true' });
	await act('damage', { characterId: ace, track: 'stun', value: '20', from: '0' });
	expect((await order()).fighters).toMatchObject([
		{ name: 'Grit', seized: true, down: false },
		{ name: 'Ace', seized: false, down: true }
	]);
	await act('endCombat');
	expect((await seenBy(player))!.order).toBeNull();
});

it('never gives away hidden fighters, whatever they do', async () => {
	const ghost = await npc('Ghost');
	const empty = await stamp();
	// An ambush: as long as nobody they know of is in it, there is no fight.
	await act('startCombat', { fighter: ghost, name: 'Sniper', value: '9', dice: '1' });
	expect((await seenBy(player))!.order).toBeNull();
	expect(await stamp()).toBe(empty);
	await act('addFighters', { fighter: [grit, ace] });
	await score('Grit', 12);
	await score('Ace', 15);

	/** Something that players must not notice: the same page, and nothing that makes it load again. */
	const unnoticed = async (run: () => Promise<unknown>) => {
		const before = [await stamp(), await seenBy(player)];
		await run();
		const after = [await stamp(), await seenBy(player)];
		expect(after).toEqual(before);
		expect(JSON.stringify(after)).not.toMatch(/Ghost|Sniper/);
	};
	expect(await line()).toBe('1.0 Ace15 Grit12 (Ace)');
	await unnoticed(() => score('Ghost', 33));
	await unnoticed(() => score('Sniper', 14));
	// Ghost goes before everyone, which looks like a turn that has not started.
	await unnoticed(next);
	await next();
	expect(await line()).toBe('1.1 >Ace15 Grit12 (Grit)');
	// Sniper is between them.
	await unnoticed(next);
	await unnoticed(() =>
		act('damage', { characterId: ghost, track: 'physical', value: '3', from: '0' })
	);
	await next();
	expect(await line()).toBe('1.1 xAce15 >Grit12 (Ace)');
	// Ghost opens pass 2, in which everyone's score is 10 lower.
	await unnoticed(next);
	expect((await combat()).pass).toBe(2);
	await next();
	expect(await line()).toBe('1.2 >Ace5 Grit2 (Grit)');
	await unnoticed(next);
	await unnoticed(async () => act('actNow', { id: await idOf('Ghost') }));
	await unnoticed(back);
	await next();
	expect(await line()).toBe('1.2 xAce5 >Grit2 (null)');
	// Pass 3 has only Ghost in it.
	await unnoticed(next);
	expect((await combat()).pass).toBe(3);
	await unnoticed(async () => act('removeFighter', { id: await idOf('Ghost') }));
	await next();
	expect(await order()).toMatchObject({ turn: 2, pass: 0, next: null });

	// And all the way back.
	await back();
	expect(await line()).toBe('1.2 xAce5 >Grit2 (null)');
	await back();
	await back();
	expect((await combat()).fighters.find((f) => f.acting)?.name).toBe('Sniper');
	expect(await line()).toBe('1.2 >Ace5 Grit2 (Grit)');
});

it('shows an NPC once the GM does, with its place in the order and no numbers', async () => {
	const ghost = await npc('Ghost');
	await act('startCombat', { fighter: [grit, ace, ghost], name: 'Sniper', value: '9', dice: '1' });
	await score('Grit', 12);
	await score('Ace', 5);
	await score('Ghost', 20);
	await score('Sniper', 8);
	expect((await combat()).fighters.map((f) => [f.name, f.shown])).toEqual([
		['Ghost', false],
		['Grit', null],
		['Sniper', false],
		['Ace', null]
	]);
	await next();
	expect(await line()).toBe('1.0 Grit12 Ace5 (Grit)');
	await act('npcShow', { characterId: ghost, shown: 'yes' });
	await act('showFighter', { id: await idOf('Sniper'), shown: 'yes' });
	expect(await line()).toBe('1.1 >Ghost Grit12 Sniper Ace5 (Grit)');
	await act('damage', { characterId: ghost, track: 'physical', value: '10', from: '0' });
	expect((await order()).fighters[0]).toEqual({
		id: await idOf('Ghost'),
		characterId: ghost,
		name: 'Ghost',
		portrait: false,
		mine: false,
		player: false,
		score: null,
		seized: false,
		down: false,
		acting: true,
		acted: false
	});
	// Not the GM's "you" either.
	expect((await seenBy(gm))!.order!.fighters.some((f) => f.mine)).toBe(false);
	await act('showFighter', { id: await idOf('Sniper'), shown: 'no' });
	await act('npcShow', { characterId: ghost, shown: 'no' });
	expect(await line()).toBe('1.0 Grit12 Ace5 (Grit)');
});

it('shows nobody acting once a known fighter is taken out during their go', async () => {
	await act('startCombat', { fighter: [grit, ace] });
	await score('Grit', 12);
	await score('Ace', 5);
	await next();
	await next();
	expect(await line()).toBe('1.1 xGrit12 >Ace5 (Grit)');
	await act('removeFighter', { id: await idOf('Ace') });
	expect(await line()).toBe('1.1 xGrit12 (Grit)');
	// Alone in the order, nobody else is next.
	await next();
	expect(await line()).toBe('1.2 >Grit2 (null)');
});

it('has the turn order on the sheet of a character in the campaign', async () => {
	const load = async (as: Session, id: string) =>
		((await call(sheetPage.load, { ...as, params: { id } })) as { turns: Turns | null }).turns;
	const ghost = await npc('Ghost');
	await act('startCombat', { fighter: [grit, ghost] });
	const turns = await load(player, grit);
	expect(turns!.order!.fighters.map((f) => f.name)).toEqual(['Grit']);
	expect(turns!.stamp).toBe(await stamp());
	expect(await load(gm, ghost)).toBeNull();
	expect(await load(player, await seedCharacter(player.user, core, 'Loner'))).toBeNull();
});

it('is only for those in the campaign', async () => {
	const outsider = await signedIn('outsider');
	const gone = { error: 404, message: 'Campaign not found' };
	await act('startCombat', { fighter: grit });
	expect(await seenBy(outsider)).toBeNull();
	expect(await stamp(outsider)).toEqual(gone);
	// Waiting to be let in is not enough.
	await join(outsider, 'Hopeful', false);
	expect(await seenBy(outsider)).toBeNull();
	expect(await stamp(outsider)).toEqual(gone);
	expect(await call(turnsApi.GET, { params: { id: campaign } })).toMatchObject({ error: 401 });
});

it('spares admins what other GMs hide, until they ask for it on their account', async () => {
	const show = (value: string, as = admin) =>
		call(accountPage.actions.spoilers, { ...as, form: { show: value } });
	const setting = async (as: Session) =>
		((await call(accountPage.load, as)) as { spoilers: boolean | null }).spoilers;
	const lists = async () => {
		const everyone = (await call(adminCharacters.load, admin)) as {
			stats: { characters: number };
			characters: { name: string }[];
			spoilerFree: boolean;
		};
		const all = (await call(charactersPage.load, { ...admin, url: '/characters?all=1' })) as {
			characters: { name: string }[];
			spoilerFree: boolean;
		};
		const names = [everyone, all].map((l) => l.characters.map((c) => c.name));
		expect(names[1]).toEqual(names[0]);
		expect(all.spoilerFree).toBe(everyone.spoilerFree);
		return { names: names[0], count: everyone.stats.characters };
	};
	const version = async () => {
		const res = (await call(versionApi.GET, { ...admin, params: { id: campaign } })) as Response;
		return ((await res.json()) as { stamp: string }).stamp;
	};

	expect(await setting(admin)).toBe(false);
	const before = [await gmData(admin), await lists(), await version()];
	const ghost = await npc('Phantom');
	// Nothing says that there is an NPC now, or a fight that players do not know of.
	await act('startCombat', { fighter: ghost });
	expect([await gmData(admin), await lists(), await version()]).toEqual(before);
	await act('addFighters', { fighter: grit });
	const spared = await gmData(admin);
	expect(spared.screen).toMatchObject({ combat: null, npcs: [], spoilerFree: true });
	expect(spared.turns!.order!.fighters.map((f) => f.name)).toEqual(['Grit']);
	// One that players know of is no secret.
	await act('npcShow', { characterId: ghost, shown: 'yes' });
	expect((await lists()).names).toContain('Phantom');
	await act('npcShow', { characterId: ghost, shown: 'no' });
	expect((await lists()).names).not.toContain('Phantom');

	await show('yes');
	expect(await setting(admin)).toBe(true);
	const full = await gmData(admin);
	expect(full.turns).toBeNull();
	expect(full.screen).toEqual((await gmData()).screen);
	expect(full.screen.combat!.fighters).toHaveLength(2);
	expect(await version()).toBe(full.screen.stamp);
	const { names, count } = await lists();
	expect(names).toContain('Phantom');
	await show('no');
	expect((await lists()).count).toBe(count - 1);
	expect((await gmData(admin)).screen.npcs).toEqual([]);

	// Someone who runs the campaign always sees all of it, admin or not.
	await db
		.update(schema.campaigns)
		.set({ gmId: admin.user.id })
		.where(eq(schema.campaigns.id, campaign));
	expect((await gmData(admin)).screen.combat!.fighters).toHaveLength(2);
	expect((await lists()).names).toContain('Phantom');

	expect(await setting(player)).toBeNull();
	expect(await show('yes', player)).toMatchObject({ error: 403 });
});
