// SPDX-License-Identifier: GPL-3.0-or-later
// The initiative tracker: running a fight from start to end on the GM screen, and who may.
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import {
	adjustScore,
	MAX_FIGHTERS,
	rollScores,
	setMode,
	type CombatFighter
} from '#lib/server/campaign-combat.ts';
import {
	approveRequest,
	createCampaign,
	joinCampaign,
	removeFromCampaign
} from '#lib/server/campaigns.ts';
import { importCharacters } from '#lib/server/characters.ts';
import * as schema from '#lib/server/db/schema.ts';
import type { GmScreen } from '#lib/server/gm-screen.ts';
import { PackStorage } from '#lib/server/rules/storage.ts';
import {
	call,
	chum5,
	cleanup,
	db,
	env,
	file,
	seedCharacter,
	seedRules,
	signedIn,
	type CallOptions
} from '#lib/server/test-app.ts';
import * as page from './[id]/gm/+page.server.ts';
import * as version from '../api/campaigns/[id]/version/+server.ts';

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
	grit = await join('Grit');
	ace = await join('Ace');
});

const screen = async () =>
	((await call(page.load, { ...gm, params: { id: campaign } })) as { screen: GmScreen }).screen;
const combat = async () => (await screen()).combat!;
const act = (action: keyof typeof page.actions, form: CallOptions['form'] = {}, as = gm) =>
	call(page.actions[action], { ...as, params: { id: campaign }, form });
const refusal = (status: number, message: string) => ({ status, data: { message } });

const fighter = async (name: string): Promise<CombatFighter> =>
	(await combat()).fighters.find((f) => f.name === name)!;
/** An action on one fighter. */
const on = async (name: string, action: keyof typeof page.actions, form = {}) =>
	act(action, { id: (await fighter(name)).id, ...form });
const score = async (name: string, to: number) => on(name, 'score', { score: String(to) });
const next = async () => act('next', { at: (await combat()).at });
const back = async () => act('undo', { at: (await combat()).at });
const scores = async () =>
	Object.fromEntries((await combat()).fighters.map((f) => [f.name, f.score]));
const acting = async () => (await combat()).fighters.find((f) => f.acting)?.name;
const hurt = (track: string, value: number) =>
	act('damage', { characterId: grit, track, value: String(value), from: '0' });
const guard = { name: ' Guard  1', value: '6', dice: '2' };
const start = () => act('startCombat', { fighter: [grit, ace], ...guard });

it('runs a fight from the first roll to a new turn, and back', async () => {
	expect((await screen()).combat).toBeNull();
	expect(await start()).toEqual({ ok: true });
	let c = await combat();
	expect(c).toMatchObject({ turn: 1, pass: 0, unrolled: 3, canUndo: false });
	expect(c.next).toEqual({ kind: 'rolls', name: null });
	expect(await next()).toMatchObject(refusal(409, 'Someone still has to roll initiative.'));

	await score('Grit', 15);
	await score('Ace', 21);
	await act('roll');
	const rolled = (await scores())['Guard 1']!;
	expect(rolled).toBeGreaterThanOrEqual(8);
	expect(rolled).toBeLessThanOrEqual(18);
	await score('Guard 1', 9);
	expect((await combat()).next).toEqual({ kind: 'fighter', name: 'Ace' });

	await next();
	expect(await acting()).toBe('Ace');
	await next();
	expect(await acting()).toBe('Grit');
	expect((await fighter('Ace')).acted).toBe(true);
	await next();
	c = await combat();
	expect(c.fighters.map((f) => f.name)).toEqual(['Ace', 'Grit', 'Guard 1']);
	expect(c.next).toEqual({ kind: 'pass', name: 'Ace' });
	await next();
	expect(await combat()).toMatchObject({ turn: 1, pass: 2 });
	expect(await acting()).toBe('Ace');
	expect(await scores()).toEqual({ Ace: 11, Grit: 5, 'Guard 1': -1 });

	// Back over the pass, then forward again.
	await back();
	expect(await combat()).toMatchObject({ pass: 1 });
	expect(await acting()).toBe('Guard 1');
	expect(await scores()).toEqual({ Ace: 21, Grit: 15, 'Guard 1': 9 });
	expect((await combat()).fighters.map((f) => f.acted)).toEqual([true, true, false]);
	for (let i = 0; i < 3; i++) await next();
	expect(await combat()).toMatchObject({ pass: 3 });
	expect(await scores()).toEqual({ Ace: 1, Grit: -5, 'Guard 1': -11 });

	await on('Grit', 'seize', { seized: 'true' });
	expect((await combat()).next).toEqual({ kind: 'turn', name: null });
	await next();
	expect(await combat()).toMatchObject({ turn: 2, pass: 0, unrolled: 3 });
	expect((await fighter('Grit')).seized).toBe(false);
	await act('addFighters', { name: 'Late', value: '5', dice: '1' });
	await back();
	expect(await combat()).toMatchObject({ turn: 1, pass: 3 });
	expect(await scores()).toEqual({ Ace: 1, Grit: -5, 'Guard 1': -11, Late: null });
	expect((await fighter('Grit')).seized).toBe(true);

	await act('endCombat');
	expect((await screen()).combat).toBeNull();
	expect(await act('next', { at: '' })).toMatchObject(refusal(409, 'That combat has ended.'));
});

it('halves the first score of a fight for Combat Paralysis', async () => {
	const xml = (name: string) =>
		chum5(name).replace(
			'<gears>',
			`<qualities><quality><guid>b0000000-0000-0000-0000-000000000001</guid><name>Combat Paralysis</name><qualitytype>Negative</qualitytype><qualitysource>Selected</qualitysource><bp>-12</bp></quality></qualities><gears>`
		);
	const [out] = await importCharacters(db, storage, {
		owner: player.user,
		rulesetId: core,
		files: [{ name: 'Frozen.chum5', bytes: new TextEncoder().encode(xml('Frozen')) }]
	});
	if (!out?.ok) throw new Error('import failed');
	await joinCampaign(db, storage, player.user, campaign, { characterId: out.id });
	await approveRequest(db, storage, gm.user, campaign, out.id);
	const roll = () => rollScores(db, storage, gm.user, campaign, undefined, () => 5);
	const initiative = async (name: string) => Number.parseInt((await fighter(name)).initiative, 10);
	await act('startCombat', { fighter: [grit, out.id] });
	expect(await fighter('Frozen')).toMatchObject({ halved: true });
	expect(await fighter('Grit')).toMatchObject({ halved: false });
	await roll();
	const full = (await initiative('Frozen')) + 5;
	expect(full % 2).toBe(1);
	expect(await scores()).toEqual({ Grit: full, Frozen: (full + 1) / 2 });
	expect(await fighter('Frozen')).toMatchObject({ halved: false });

	// The next turn is a normal one.
	while ((await combat()).turn === 1) await next();
	expect(await fighter('Frozen')).toMatchObject({ halved: false });
	await roll();
	expect(await scores()).toEqual({ Grit: full, Frozen: full });

	// Someone who joins later freezes then, and a typed score stays as it is.
	await act('removeFighter', { id: (await fighter('Frozen')).id });
	await act('addFighters', { fighter: out.id });
	expect(await fighter('Frozen')).toMatchObject({ halved: true });
	await score('Frozen', 7);
	expect(await fighter('Frozen')).toMatchObject({ halved: false, score: 7 });
});

it('counts a double click on Next or Back once', async () => {
	await start();
	await act('roll');
	const { at } = await combat();
	await Promise.all([act('next', { at }), act('next', { at })]);
	const after = await combat();
	expect(after.fighters.filter((f) => f.acted)).toEqual([]);
	expect(after.fighters[0].acting).toBe(true);
	await Promise.all([act('undo', { at: after.at }), act('undo', { at: after.at })]);
	expect(await combat()).toMatchObject({ pass: 0, canUndo: false });
	expect(await back()).toEqual({ ok: true });
});

it('changes the score with the wounds on the sheet, and passes over who is down', async () => {
	await start();
	await score('Grit', 15);
	await score('Ace', 14);
	await score('Guard 1', 5);
	const before = Number((await fighter('Grit')).initiative.split(' ')[0]);
	await hurt('physical', 3);
	const now = Number((await fighter('Grit')).initiative.split(' ')[0]);
	expect(now).toBe(before - 1);
	expect((await scores()).Grit).toBe(14);
	// A score typed now has the wound in it already.
	await score('Grit', 20);
	expect((await scores()).Grit).toBe(20);
	await hurt('stun', 20);
	expect((await fighter('Grit')).down).toBe(true);
	await next();
	expect(await acting()).toBe('Ace');
});

it('takes interrupt actions off, and earlier passes off a late roll', async () => {
	await start();
	expect(await on('Grit', 'adjust', { by: '-5' })).toMatchObject(
		refusal(409, 'They have not rolled yet.')
	);
	await score('Grit', 25);
	await score('Ace', 12);
	await score('Guard 1', 2);
	await on('Grit', 'adjust', { by: '-10' });
	expect((await scores()).Grit).toBe(15);
	expect(await on('Grit', 'adjust', { by: 'x' })).toMatchObject(
		refusal(400, 'Type a whole number.')
	);
	for (const bad of ['', '1.5', '999'])
		expect(await on('Grit', 'score', { score: bad })).toMatchObject(
			refusal(400, 'Type the score as a whole number.')
		);
	for (let i = 0; i < 4; i++) await next();
	expect(await combat()).toMatchObject({ pass: 2 });
	await act('addFighters', { name: 'Typed', value: '9', dice: '1' });
	await act('addFighters', { name: 'Rolled', value: '9', dice: '1' });
	await score('Typed', 13);
	await rollScores(db, storage, gm.user, campaign, (await fighter('Rolled')).id, () => 4);
	expect(await scores()).toMatchObject({ Typed: 3, Rolled: 3 });
	// Rolling again changes nobody who has a score.
	await act('roll');
	expect(await scores()).toMatchObject({ Typed: 3, Rolled: 3 });
});

it('lets someone act out of turn', async () => {
	await start();
	expect(await on('Grit', 'actNow')).toMatchObject(refusal(409, 'Start the turn first.'));
	await score('Grit', 25);
	await score('Ace', 12);
	await score('Guard 1', 2);
	await next();
	await on('Guard 1', 'actNow');
	await on('Guard 1', 'actNow');
	expect(await acting()).toBe('Guard 1');
	expect((await fighter('Grit')).acted).toBe(true);
	await next();
	expect(await acting()).toBe('Ace');
	await back();
	await back();
	expect(await acting()).toBe('Grit');
	expect((await fighter('Grit')).acted).toBe(false);
});

it('rolls the dice gained or lost by going into the matrix', async () => {
	await start();
	// The test characters have no commlink, so theirs is only the physical one.
	expect((await fighter('Grit')).modes).toEqual(['physical']);
	expect(await on('Grit', 'mode', { mode: 'hot' })).toMatchObject(
		refusal(400, 'They have no initiative of that kind.')
	);
	await act('npcQuick', {
		name: 'Decker',
		copies: '1',
		'number:initiative': '9',
		'number:matrix': '13',
		'number:physical': '10'
	});
	await act('addFighters', { fighter: (await screen()).npcs[0].id });
	const { id, modes, initiative } = await fighter('Decker');
	expect(modes).toEqual(['physical', 'ar', 'cold', 'hot']);
	expect((await fighter('Guard 1')).modes).toEqual(['physical']);
	// Before the roll there is nothing to add up.
	expect(await on('Decker', 'mode', { mode: 'hot' })).toEqual({ ok: true });
	const hot = (await fighter('Decker')).initiative;
	expect(hot).toMatch(/\+ 4d6$/);
	await on('Decker', 'mode', { mode: 'physical' });
	await score('Decker', 10);
	const value = (s: string) => Number(s.split(' ')[0]);
	const rolled = await setMode(db, storage, gm.user, campaign, id, 'hot', () => 2);
	expect(rolled).toEqual({ dice: 3, by: 6 });
	expect((await scores()).Decker).toBe(16 + value(hot) - value(initiative));
	await setMode(db, storage, gm.user, campaign, id, 'physical', () => 2);
	expect((await scores()).Decker).toBe(10);
	// Augmented reality changes nothing here.
	expect(await on('Decker', 'mode', { mode: 'ar' })).toEqual({ ok: true });
	expect((await scores()).Decker).toBe(10);
	expect(await on('Decker', 'mode', { mode: 'cold' })).toMatchObject({
		done: expect.stringMatching(
			/^Gained 2 initiative dice and rolled \d+, which is added/
		) as string
	});
	expect(await on('Decker', 'mode', { mode: 'hot' })).toMatchObject({
		done: expect.stringMatching(/^Gained 1 initiative die and/) as string
	});
	expect(await on('Decker', 'mode', { mode: 'physical' })).toMatchObject({
		done: expect.stringMatching(
			/^Lost 3 initiative dice and rolled \d+, which is taken off/
		) as string
	});
	for (const mode of ['astral', 'nope'])
		expect(await on('Decker', 'mode', { mode })).toMatchObject(
			refusal(400, 'They have no initiative of that kind.')
		);
});

it('has only characters of the campaign in it, each once', async () => {
	const waiting = await join('Hopeful', false);
	const elsewhere = await seedCharacter(gm.user, core, 'Private');
	const nobody = refusal(400, 'Pick who is in the fight.');
	expect(await act('startCombat', { fighter: [waiting, elsewhere] })).toMatchObject(nobody);
	expect((await screen()).combat).toBeNull();
	await act('startCombat', { fighter: grit });
	expect(await start()).toMatchObject(
		refusal(409, 'A combat is already running in this campaign.')
	);
	await act('addFighters', { fighter: [grit, ace] });
	expect((await combat()).fighters.map((f) => f.characterId).sort()).toEqual([grit, ace].sort());
	for (const [form, message] of [
		[{ ...guard, name: ' ' }, 'Give them a name.'],
		[{ ...guard, name: 'x'.repeat(101) }, 'A name can have 100 characters at most.'],
		[{ ...guard, value: '' }, 'Initiative is a whole number from 0 to 200.'],
		[{ ...guard, dice: '6' }, 'Initiative dice are from 1 to 5.']
	] as const)
		expect(await act('addFighters', form)).toMatchObject(refusal(400, message));
	const [{ id: combatId }] = await db.select().from(schema.campaignCombats);
	await db.insert(schema.campaignFighters).values(
		Array.from({ length: MAX_FIGHTERS - 2 }, (_, i) => ({
			id: `extra-${i}`,
			combatId,
			name: 'Extra',
			toss: i
		}))
	);
	expect(await act('addFighters', guard)).toMatchObject(
		refusal(400, 'A fight can have 100 fighters at most.')
	);
});

it('goes on when whoever is acting is removed or leaves the campaign', async () => {
	await start();
	await score('Grit', 25);
	await score('Ace', 12);
	await score('Guard 1', 2);
	await next();
	const { id } = await fighter('Grit');
	await removeFromCampaign(db, player.user, campaign, grit);
	expect(await combat()).toMatchObject({ next: { kind: 'fighter', name: 'Ace' } });
	expect(await act('adjust', { id, by: '-5' })).toMatchObject(
		refusal(409, 'They are no longer in the fight.')
	);
	await next();
	expect(await acting()).toBe('Ace');
	await on('Ace', 'removeFighter');
	expect(await acting()).toBeUndefined();
	await next();
	expect(await acting()).toBe('Guard 1');
	await on('Guard 1', 'removeFighter');
	expect((await combat()).next).toEqual({ kind: 'none', name: null });
	expect(await next()).toMatchObject(refusal(409, 'Nobody is left to act.'));
	// A character that is deleted is out as well.
	await act('addFighters', { fighter: ace });
	await db.delete(schema.characters).where(eq(schema.characters.id, ace));
	expect((await combat()).fighters).toEqual([]);
});

it('has NPCs in it, with a full sheet or typed-in stats', async () => {
	await act('npcQuick', {
		name: 'Ganger',
		copies: '2',
		'number:initiative': '9',
		'number:dice': '2',
		'number:physical': '10',
		'attribute:REA': '4'
	});
	await act('npcImport', { rulesetId: core, files: file('Boss.chum5', chum5('Boss')) });
	const { npcs } = await screen();
	expect(npcs.map((n) => n.name)).toEqual(['Boss', 'Ganger', 'Ganger 2']);
	const [boss, ganger, second] = npcs;
	await act('startCombat', { fighter: [grit, ...npcs.map((n) => n.id)] });
	expect(await fighter('Ganger')).toMatchObject({ initiative: '9 + 2d6', characterId: ganger.id });
	expect((await fighter('Boss')).initiative).toBe(boss.initiative);
	await rollScores(db, storage, gm.user, campaign, (await fighter('Ganger')).id, () => 4);
	await score('Ganger 2', 14);
	await score('Boss', 12);
	await score('Grit', 11);
	expect((await scores()).Ganger).toBe(17);

	// Each has its own wounds, which count here too.
	const wound = (id: string, track: string, value: string) =>
		act('damage', { characterId: id, track, value, from: '0' });
	await wound(ganger.id, 'physical', '6');
	expect(await scores()).toEqual({ Ganger: 15, 'Ganger 2': 14, Boss: 12, Grit: 11 });
	await next();
	expect(await acting()).toBe('Ganger');
	await wound(second.id, 'physical', '10');
	expect((await fighter('Ganger 2')).down).toBe(true);
	await next();
	expect(await acting()).toBe('Boss');

	// Removing an NPC, or keeping only its sheet, takes it out of the fight.
	await act('npcRemove', { characterId: boss.id, keep: 'yes' });
	await act('npcRemove', { characterId: second.id });
	expect((await combat()).fighters.map((f) => f.name)).toEqual(['Ganger', 'Grit']);
	await next();
	expect(await acting()).toBe('Grit');
});

it('is changed by the GM and admins only', async () => {
	const gone = { error: 404, message: 'Campaign not found.' };
	expect(await act('startCombat', { fighter: grit }, player)).toEqual(gone);
	expect(await act('startCombat', { fighter: grit }, admin)).toEqual({ ok: true });
	const { id } = await fighter('Grit');
	for (const action of [
		'addFighters',
		'removeFighter',
		'endCombat',
		'next',
		'undo',
		'actNow',
		'roll',
		'score',
		'adjust',
		'seize',
		'showFighter',
		'mode'
	] as const)
		expect(await act(action, { id, fighter: ace }, player), action).toEqual(gone);
	await expect(adjustScore(db, player.user, campaign, id, 1)).rejects.toThrow('not found');
	expect((await combat()).fighters).toHaveLength(1);
});

it('has a new stamp after every change to the fight', async () => {
	const seen: string[] = [];
	const changed = async () => {
		const res = (await call(version.GET, { ...gm, params: { id: campaign } })) as Response;
		const { stamp } = (await res.json()) as { stamp: string };
		expect(seen).not.toContain(stamp);
		expect((await screen()).stamp).toBe(stamp);
		seen.push(stamp);
	};
	await changed();
	await start();
	await changed();
	await act('roll');
	await changed();
	await next();
	await changed();
	await on('Grit', 'seize', { seized: 'true' });
	await changed();
	await act('endCombat');
	// Another fight is not mistaken for the one before.
	await start();
	await changed();
});
