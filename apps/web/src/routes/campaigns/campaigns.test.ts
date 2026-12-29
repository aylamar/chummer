// SPDX-License-Identifier: GPL-3.0-or-later
// Campaigns through their pages, and what being in one allows on the character's own routes.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { parseCharacter } from '@chummer/engine';
import {
	approveRequest,
	createCampaign,
	joinCampaign,
	MAX_CAMPAIGNS,
	updateCampaign,
	type CampaignSummary,
	type CampaignView
} from '#lib/server/campaigns.ts';
import { getCharacter, listCharacters } from '#lib/server/characters.ts';
import * as schema from '#lib/server/db/schema.ts';
import { editCharacter, loadForEdit } from '#lib/server/edit.ts';
import { createRuleset, deleteRuleset, listRulesets } from '#lib/server/rules/rulesets.ts';
import { PackStorage } from '#lib/server/rules/storage.ts';
import {
	auditActions,
	call,
	cleanup,
	db,
	env,
	file,
	seedCharacter,
	seedRules,
	signedIn
} from '#lib/server/test-app.ts';
import * as list from './+page.server.ts';
import * as page from './[id]/+page.server.ts';
import * as join from './[id]/join/+page.server.ts';
import * as portrait from './[id]/portraits/[character]/+server.ts';
import * as stamps from '../api/campaigns/[id]/page/+server.ts';
import * as invite from './invite/[token]/+page.server.ts';
import * as create from './new/+page.server.ts';
import * as sheet from '../characters/[id]/+page.server.ts';
import * as download from '../characters/[id]/export.chum5/+server.ts';
import * as rulesetPage from '../characters/[id]/ruleset/+page.server.ts';

vi.mock('$app/env/private', async () => (await import('#lib/server/test-app.ts')).env);
vi.mock('$app/server', async () => (await import('#lib/server/test-app.ts')).appServer);

type Session = Awaited<ReturnType<typeof signedIn>>;
let gm: Session;
let alice: Session;
let bob: Session;
let admin: Session;
let core: string;
let house: string;
let grit: string;
const storage = new PackStorage(env.DATA_DIR);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

beforeAll(async () => {
	gm = await signedIn('gamemaster');
	alice = await signedIn('alice');
	bob = await signedIn('bob');
	admin = await signedIn('boss', 'admin');
	core = await seedRules();
	const [{ basePackId }] = await listRulesets(db);
	house = (await createRuleset(db, { name: 'House', basePackId, enabledBooks: ['SR5'] })).id;
});
afterAll(cleanup);

beforeEach(async () => {
	await db.delete(schema.campaigns);
	grit = await seedCharacter(alice.user, core, 'Grit');
});

const fields = { name: 'Seattle', description: 'Runs', visibility: 'private', rulesetId: '' };
const start = (o: Partial<typeof fields> = {}, as = gm) =>
	createCampaign(db, as.user, { ...fields, ...o });
const view = async (id: string, as: Session) =>
	(await call(page.load, { ...as, params: { id } })) as {
		campaign: Omit<CampaignView, 'inviteToken'>;
		inviteUrl: string | null;
		error?: number;
	};
const tokenOf = async (id: string) => (await view(id, gm)).inviteUrl!.split('/').at(-1)!;
const act = (
	name: keyof typeof page.actions,
	id: string,
	as: Session,
	form: Record<string, string> = {}
) => call(page.actions[name], { ...as, params: { id }, form });
const enter = (id: string, as: Session, form: Record<string, string>) =>
	call(join.actions.default, { ...as, params: { id }, form: { version: '1', ...form } });
/** Put a character in a campaign with the invite link. */
const joined = async (id: string, as = alice, characterId = grit) =>
	expect(await enter(id, as, { characterId, invite: await tokenOf(id) })).toEqual({
		redirect: `/campaigns/${id}`
	});
const names = (xs: { name: string }[]) => xs.map((x) => x.name);

describe('starting and running a campaign', () => {
	it('is open to anyone with an account, who becomes its GM', async () => {
		expect(await call(create.load, { ...bob })).toMatchObject({
			rulesets: expect.arrayContaining([{ id: core, name: 'Core' }]) as unknown
		});
		const { redirect } = (await call(create.actions.default, { ...bob, form: fields })) as {
			redirect: string;
		};
		const id = redirect.split('/').at(-1)!;
		expect(await view(id, bob)).toMatchObject({
			campaign: { name: 'Seattle', isGm: true, manages: true, gmName: 'bob' }
		});
		expect(await auditActions()).toContain('campaign.create');
	});

	it('refuses bad settings', async () => {
		for (const [form, message] of [
			[{ name: ' ' }, /name/],
			[{ name: 'x'.repeat(101) }, /100/],
			[{ description: 'x'.repeat(5001) }, /5000/],
			[{ visibility: 'secret' }, /public or private/],
			[{ rulesetId: 'gone' }, /no longer exists/]
		] as const)
			expect(
				await call(create.actions.default, { ...gm, form: { ...fields, ...form } })
			).toMatchObject({
				status: 400,
				data: { message: expect.stringMatching(message) as unknown }
			});
	});

	it('limits how many one user runs', async () => {
		await db.insert(schema.campaigns).values(
			Array.from({ length: MAX_CAMPAIGNS }, (_, i) => ({
				id: `c${i}`,
				gmId: bob.user.id,
				name: 'x',
				inviteToken: `t${i}`
			}))
		);
		await expect(start({}, bob)).rejects.toThrow(/at most/);
	});

	it('lets only the GM and admins change or delete it', async () => {
		const id = await start({ visibility: 'public' });
		for (const name of ['update', 'resetLink', 'approve', 'delete'] as const)
			expect(await act(name, id, alice, fields)).toMatchObject({ error: 404 });
		expect(await act('update', id, gm, { ...fields, name: 'Berlin' })).toEqual({
			done: 'Settings saved.'
		});
		expect((await view(id, admin)).campaign).toMatchObject({
			name: 'Berlin',
			isGm: false,
			manages: true
		});
		await act('update', id, gm, fields);
		await joined(id);
		expect(await act('delete', id, admin)).toEqual({ redirect: '/campaigns' });
		expect(await getCharacter(db, alice.user, grit)).toBeDefined();
		expect(await getCharacter(db, gm.user, grit)).toBeUndefined();
	});

	it('hides private campaigns, and lists public ones', async () => {
		const hidden = await start({ name: 'Hidden' });
		await start({ name: 'Open', visibility: 'public' });
		type Lists = Record<'running' | 'playing' | 'open' | 'others', CampaignSummary[]>;
		const lists = (as: Session) => call(list.load, { ...as }) as Promise<Lists>;
		const seen = await lists(alice);
		expect(names(seen.open)).toEqual(['Open']);
		expect(seen.others).toEqual([]);
		expect(names((await lists(gm)).running)).toEqual(['Hidden', 'Open']);
		expect(names((await lists(admin)).others)).toEqual(['Hidden']);
		expect(await view(hidden, alice)).toMatchObject({ error: 404 });
		expect(await call(join.load, { ...alice, params: { id: hidden } })).toMatchObject({
			error: 404
		});
		expect(await enter(hidden, alice, { characterId: grit })).toMatchObject({ error: 404 });
		await joined(hidden);
		expect((await lists(alice)).playing).toMatchObject([
			{ name: 'Hidden', characters: 1, mine: [{ name: 'Grit', pending: false }] }
		]);
	});
});

describe('joining and leaving', () => {
	it('goes through the invite link at once, until the link is replaced', async () => {
		const id = await start();
		const token = await tokenOf(id);
		const to = (await call(invite.load, { ...alice, params: { token } })) as { redirect: string };
		expect(to.redirect).toBe(`/campaigns/${id}/join?invite=${token}`);
		expect(
			await call(join.load, { ...alice, params: { id }, url: `${to.redirect}&character=${grit}` })
		).toMatchObject({ direct: true, character: { name: 'Grit', ruleset: 'Core' }, preview: null });
		await joined(id);
		expect((await view(id, alice)).inviteUrl).toBeNull();

		await act('resetLink', id, gm);
		expect(await call(invite.load, { ...bob, params: { token } })).toMatchObject({ error: 404 });
		expect(await call(invite.load, { ...bob, params: { token: 'x'.repeat(65) } })).toMatchObject({
			error: 404
		});
		const other = await seedCharacter(bob.user, core, 'Fixer');
		expect(await enter(id, bob, { characterId: other, invite: token })).toMatchObject({
			error: 404
		});
	});

	it('needs the GM’s approval in a public campaign', async () => {
		const id = await start({ visibility: 'public' });
		expect(await call(join.load, { ...alice, params: { id } })).toMatchObject({ direct: false });
		await enter(id, alice, { characterId: grit });
		// A request opens nothing to the GM.
		expect(await getCharacter(db, gm.user, grit)).toBeUndefined();
		expect((await view(id, gm)).campaign.characters).toMatchObject([
			{ name: 'Grit', pending: true, player: 'alice' }
		]);
		expect((await view(id, bob)).campaign.characters).toEqual([]);
		expect(await act('approve', id, bob, { characterId: grit })).toMatchObject({ error: 404 });
		expect(await act('approve', id, gm, { characterId: grit })).toMatchObject({
			done: expect.any(String) as unknown
		});
		expect(await getCharacter(db, gm.user, grit)).toBeDefined();
		expect(await act('approve', id, gm, { characterId: 'gone' })).toMatchObject({ error: 404 });
	});

	it('takes only a free character of one’s own', async () => {
		const id = await start({ visibility: 'public' });
		const bobs = await seedCharacter(bob.user, core, 'Fixer');
		expect(await enter(id, alice, { characterId: bobs })).toMatchObject({ status: 400 });
		await enter(id, alice, { characterId: grit });
		const second = await start({ name: 'Second', visibility: 'public' });
		expect(await enter(second, alice, { characterId: grit })).toMatchObject({
			status: 409,
			data: { message: expect.stringContaining('already in a campaign') as unknown }
		});
		const { characters } = (await call(join.load, { ...alice, params: { id: second } })) as {
			characters: { id: string }[];
		};
		expect(characters.some((c) => c.id === grit)).toBe(false);
	});

	it('lets a GM play in their own campaign without asking themselves', async () => {
		const id = await start();
		const own = await seedCharacter(gm.user, core, 'Johnson');
		await enter(id, gm, { characterId: own });
		expect((await view(id, gm)).campaign).toMatchObject({
			plays: true,
			characters: [{ name: 'Johnson', mine: true, pending: false }]
		});
	});

	it('ends the GM’s access when a character leaves or is removed', async () => {
		const id = await start();
		await joined(id);
		expect(await act('remove', id, bob, { characterId: grit })).toMatchObject({ error: 404 });
		// Alice can no longer see a private campaign she has left.
		expect(await act('remove', id, alice, { characterId: grit })).toEqual({
			redirect: '/campaigns'
		});
		expect(await getCharacter(db, gm.user, grit)).toBeUndefined();
		await joined(id);
		expect(await act('remove', id, gm, { characterId: grit })).toMatchObject({
			done: expect.any(String) as unknown
		});
		expect(await getCharacter(db, gm.user, grit)).toBeUndefined();
		expect(await auditActions()).toEqual(
			expect.arrayContaining(['campaign.join', 'campaign.leave', 'campaign.remove']) as unknown
		);
	});
});

describe('what the GM and players may do', () => {
	let id: string;
	beforeEach(async () => {
		id = await start();
		await joined(id);
	});

	it('lets the GM edit the character, as themselves', async () => {
		expect(await call(sheet.load, { ...gm, params: { id: grit } })).toMatchObject({
			character: { owns: false, player: 'alice', campaign: { id, name: 'Seattle' } },
			shares: []
		});
		await call(sheet.actions.damage, {
			...gm,
			params: { id: grit },
			form: { track: 'physical', value: '2' }
		});
		const row = (await getCharacter(db, alice.user, grit))!;
		expect(parseCharacter(row.doc).condition.physical).toBe(2);
		await editCharacter(db, storage, gm.user, grit, {
			version: row.version,
			commands: [{ type: 'addExpense', kind: 'Karma', amount: 5, reason: 'Run' }]
		});
		const actors = await db
			.select({ actor: schema.characterVersions.actorId })
			.from(schema.characterVersions)
			.where(eq(schema.characterVersions.characterId, grit));
		expect(actors.filter((a) => a.actor === gm.user.id)).toHaveLength(2);
		// It stays off the GM's own list.
		expect((await listCharacters(db, gm.user)).some((c) => c.id === grit)).toBe(false);
	});

	it('keeps deleting, copying, exporting, tagging and sharing for the owner and admins', async () => {
		const forms = { delete: {}, duplicate: {}, share: {}, tags: { tags: 'x' } };
		for (const [name, form] of Object.entries(forms))
			expect(
				await call(sheet.actions[name as keyof typeof forms], {
					...gm,
					params: { id: grit },
					form
				})
			).toMatchObject({ error: 404 });
		expect(await call(download.GET, { ...gm, params: { id: grit } })).toMatchObject({ error: 404 });
		for (const as of [alice, admin])
			expect(await call(download.GET, { ...as, params: { id: grit } })).toBeInstanceOf(Response);
		expect(await call(sheet.actions.share, { ...admin, params: { id: grit } })).toEqual({
			shared: true
		});
	});

	it('links contacts to the player’s characters, which the GM gets no list of', async () => {
		const npc = await seedCharacter(gm.user, core, 'Villain');
		const own = await seedCharacter(alice.user, core, 'Backup');
		for (const as of [alice, admin]) {
			const { linkableCharacters } = await loadForEdit(db, storage, as.user, grit);
			const ids = linkableCharacters!.map((c) => c.id);
			expect(ids).toContain(own);
			expect(ids).not.toContain(npc);
		}
		const state = await loadForEdit(db, storage, gm.user, grit);
		expect(state.linkableCharacters).toBeNull();
		expect(JSON.stringify(state)).not.toContain('Backup');
		const link = (linkedCharacter: string) =>
			editCharacter(db, storage, gm.user, grit, {
				version: state.version,
				commands: [{ type: 'addContact', name: 'X', linkedCharacter } as never]
			});
		await expect(link(npc)).rejects.toThrow(/same player/);
		// Saving answers the GM with no list either.
		const saved = await editCharacter(db, storage, gm.user, grit, {
			version: state.version,
			commands: [{ type: 'setIdentity', field: 'eyes', value: 'Green' }]
		});
		expect(saved.linkableCharacters).toBeNull();
	});

	it('shows players the others’ names, metatypes and portraits only', async () => {
		const other = await seedCharacter(bob.user, core, 'Fixer');
		await joined(id, bob, other);
		await call(sheet.actions.portrait, {
			...alice,
			params: { id: grit },
			form: { portrait: file('p.png', PNG) }
		});
		const { campaign } = await view(id, bob);
		expect(campaign.characters.find((c) => c.id === grit)).toEqual({
			id: grit,
			name: 'Grit',
			metatype: 'Human',
			portrait: true,
			pending: false,
			mine: false,
			player: null,
			otherRuleset: false
		});
		expect(await getCharacter(db, bob.user, grit)).toBeUndefined();
		const image = (as: Session, character: string) =>
			call(portrait.GET, { ...as, params: { id, character } });
		expect(((await image(bob, grit)) as Response).headers.get('content-type')).toBe('image/png');
		expect(await image(bob, other)).toMatchObject({ error: 404 });
		const outsider = await signedIn('eve');
		expect(await image(outsider, grit)).toMatchObject({ error: 404 });
	});
});

describe('a locked ruleset', () => {
	const rulesetOf = async () => (await getCharacter(db, alice.user, grit))!.rulesetId;

	it('warns first, then switches the character as it joins', async () => {
		const id = await start({ rulesetId: house });
		const token = await tokenOf(id);
		const shown = await call(join.load, {
			...alice,
			params: { id },
			url: `/?invite=${token}&character=${grit}`
		});
		expect(shown).toMatchObject({ preview: { ruleset: { id: house } }, problem: '' });
		const form = { characterId: grit, invite: token };
		expect(await enter(id, alice, form)).toMatchObject({ status: 409 });
		expect(await rulesetOf()).toBe(core);
		// Changed since the preview: nothing happens, not even the joining.
		expect(await enter(id, alice, { ...form, rulesetId: house, version: '9' })).toMatchObject({
			status: 409
		});
		expect((await view(id, gm)).campaign.characters).toEqual([]);
		expect(await enter(id, alice, { ...form, rulesetId: house })).toMatchObject({
			redirect: `/campaigns/${id}`
		});
		expect(await rulesetOf()).toBe(house);
	});

	it('switches on approval, unless the GM changed the lock since the player agreed', async () => {
		const id = await start({ rulesetId: house, visibility: 'public' });
		await enter(id, alice, { characterId: grit, rulesetId: house });
		expect(await rulesetOf()).toBe(core);
		await act('approve', id, gm, { characterId: grit });
		expect(await rulesetOf()).toBe(house);

		const other = await start({ name: 'Other', visibility: 'public' });
		const spare = await seedCharacter(alice.user, core, 'Spare');
		await enter(other, alice, { characterId: spare });
		await act('update', other, gm, { ...fields, rulesetId: house });
		expect(await act('approve', other, gm, { characterId: spare })).toMatchObject({
			status: 409,
			data: { message: expect.stringContaining('not agreed') as unknown }
		});
	});

	it('keeps members on it, and points out those who are not yet', async () => {
		const id = await start();
		await joined(id);
		await act('update', id, gm, { ...fields, rulesetId: house });
		expect((await view(id, alice)).campaign.characters).toMatchObject([{ otherRuleset: true }]);
		const change = (rulesetId: string, version: number) =>
			call(rulesetPage.actions.default, {
				...alice,
				params: { id: grit },
				form: { rulesetId, version: String(version) }
			});
		expect(await change(house, 1)).toMatchObject({ redirect: `/characters/${grit}` });
		expect((await view(id, alice)).campaign.characters).toMatchObject([{ otherRuleset: false }]);
		expect(await change(core, 2)).toMatchObject({
			status: 400,
			data: { message: 'Seattle only allows the ruleset House.' }
		});
		expect(await call(rulesetPage.load, { ...alice, params: { id: grit } })).toMatchObject({
			others: [],
			lock: { campaign: 'Seattle', ruleset: 'House' }
		});
		// Restoring a version from before would bring the old ruleset back.
		await expect(
			editCharacter(db, storage, alice.user, grit, { version: 2, commands: [], restore: 1 })
		).rejects.toThrow('Seattle only allows the ruleset House.');
		await act('remove', id, alice, { characterId: grit });
		expect(await change(core, 2)).toMatchObject({ redirect: `/characters/${grit}` });
	});

	it('explains a ruleset that cannot be loaded, before joining', async () => {
		const [{ basePackId }] = await listRulesets(db);
		const broken = await createRuleset(db, { name: 'Broken', basePackId });
		await db
			.update(schema.rulesets)
			.set({ customPackIds: ['gone'] })
			.where(eq(schema.rulesets.id, broken.id));
		const id = await start({ rulesetId: broken.id });
		const invite = await tokenOf(id);
		expect(
			await call(join.load, {
				...alice,
				params: { id },
				url: `/?invite=${invite}&character=${grit}`
			})
		).toMatchObject({ preview: null, problem: expect.stringContaining('Broken') as unknown });
		expect(
			await enter(id, alice, { characterId: grit, invite, rulesetId: broken.id })
		).toMatchObject({ status: 400 });
		expect((await view(id, gm)).campaign.characters).toEqual([]);
	});

	it('opens up again when the ruleset is deleted', async () => {
		const [{ basePackId }] = await listRulesets(db);
		const temp = await createRuleset(db, { name: 'Temp', basePackId });
		const id = await start({ rulesetId: temp.id });
		await deleteRuleset(db, temp.id);
		expect((await view(id, gm)).campaign.ruleset).toBeNull();
		await joined(id);
	});
});

it('gives open pages of the campaign a new stamp for what they show', async () => {
	const id = await start({ visibility: 'public' });
	const stamp = async (as: Session) => {
		const res = (await call(stamps.GET, { ...as, params: { id } })) as Response;
		return ((await res.json()) as { stamp: string }).stamp;
	};
	const all = async () => [await stamp(gm), await stamp(alice), await stamp(bob)];
	let last = await all();
	expect((await view(id, gm)) as unknown).toMatchObject({ stamp: last[0] });
	const expectNew = async (...who: boolean[]) => {
		const now = await all();
		expect(now.map((s, i) => s !== last[i])).toEqual(who);
		last = now;
	};
	// Asking to join shows to the GM and whoever asked; being let in too.
	await joinCampaign(db, storage, alice.user, id, { characterId: grit });
	await expectNew(true, true, false);
	await approveRequest(db, storage, gm.user, id, grit);
	await expectNew(true, true, false);
	// The player's page says when something is to be confirmed, which their own changes can settle.
	await db.update(schema.campaignCharacters).set({ revision: 7 });
	await expectNew(false, true, false);

	await updateCampaign(db, gm.user, id, { ...fields, visibility: 'private' });
	const gone = { error: 404, message: 'Campaign not found' };
	expect(await call(stamps.GET, { ...bob, params: { id } })).toEqual(gone);
	expect(await call(stamps.GET, { params: { id } })).toMatchObject({ error: 401 });
});
