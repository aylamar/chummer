// SPDX-License-Identifier: GPL-3.0-or-later
// Who may do what to a character in a campaign, and to the campaign: every route against every
// kind of user. A route added later fails the first test until it is given a rule here.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
	approveRequest,
	createCampaign,
	joinCampaign,
	listCampaigns,
	removeFromCampaign,
	viewCampaign
} from '#lib/server/campaigns.ts';
import { getCharacter } from '#lib/server/characters.ts';
import * as schema from '#lib/server/db/schema.ts';
import { PackStorage } from '#lib/server/rules/storage.ts';
import {
	call,
	cleanup,
	db,
	env,
	file,
	seedCharacter,
	seedRules,
	signedIn,
	type CallOptions
} from '#lib/server/test-app.ts';
import * as campaignPage from './[id]/+page.server.ts';

vi.mock('$app/env/private', async () => (await import('#lib/server/test-app.ts')).env);
vi.mock('$app/server', async () => (await import('#lib/server/test-app.ts')).appServer);

type Module = Record<string, unknown> & { actions?: Record<string, unknown> };
const modules: Record<string, Module> = {
	...import.meta.glob<Module>('../characters/\\[id\\]/**/+*server.ts', { eager: true }),
	...import.meta.glob<Module>('../api/characters/\\[id\\]/**/+server.ts', { eager: true })
};
/** Every load function, action and endpoint of a character, by a name such as "sheet?delete". */
const routes = Object.fromEntries(
	Object.entries(modules).flatMap(([path, m]) => {
		const name = path.replace(/^\.\.\//, '').replace(/\/\+(page\.)?server\.ts$/, '');
		return [
			...['load', 'GET', 'POST'].filter((k) => m[k]).map((k) => [`${name} ${k}`, m[k]] as const),
			...Object.entries(m.actions ?? {}).map(([k, a]) => [`${name} ?/${k}`, a] as const)
		];
	})
);

const png = file('me.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));
const page = 'characters/[id]';
const api = 'api/characters/[id]';
/** What the owner, the GM and admins may do, with a request that gets as far as the character. */
const editors: Record<string, CallOptions> = {
	[`${page} load`]: {},
	[`${page} ?/damage`]: { form: { track: 'stun', value: '1' } },
	[`${page} ?/settle`]: { form: { stamp: '' } },
	[`${page} ?/training`]: { form: { trainingId: 'x', op: 'pause' } },
	[`${page} ?/portrait`]: { form: { portrait: png } },
	[`${page}/build load`]: {},
	[`${page}/career load`]: {},
	[`${page}/import load`]: {},
	[`${page}/ruleset load`]: {},
	[`${page}/ruleset ?/default`]: { form: { rulesetId: 'RULESET', version: '1' } },
	[`${api}/edit POST`]: { json: { version: 1, commands: [] } },
	[`${api}/history GET`]: {},
	[`${api}/history/[version] GET`]: { params: { version: '1' } },
	[`${api}/history/[version] POST`]: { params: { version: '1' }, json: { version: 1 } },
	[`${api}/quote POST`]: { json: { item: { type: 'addItem', kind: 'gear', name: 'Medkit' } } },
	[`${api}/records GET`]: { url: '/?kind=gear' },
	[`${api}/story POST`]: { json: {} },
	[`${api}/training POST`]: { json: { command: { type: 'improveAttribute', abbrev: 'BOD' } } },
	[`${api}/version GET`]: {},
	[`${api}/wishlist GET`]: {}
};
/** What only the owner and admins may do. */
const owners: Record<string, CallOptions> = {
	[`${page} ?/share`]: { form: {} },
	[`${page} ?/tags`]: { form: { tags: 'x' } },
	[`${page} ?/duplicate`]: { form: {} },
	[`${page} ?/delete`]: { form: {} },
	[`${page}/export.chum5 GET`]: {}
};
/** Routes that answer the same to everyone when they change nothing, so they are tested apart. */
const byEffect = [
	`${page} ?/unshare`,
	`${page} ?/mainPortrait`,
	`${page} ?/removePortrait`,
	`${page}/portraits/[pid] GET`
];

type Session = Awaited<ReturnType<typeof signedIn>>;
type Who = 'owner' | 'admin' | 'gm' | 'member' | 'requester' | 'otherGm' | 'outsider';
const people = {} as Record<Who, Session>;
const storage = new PackStorage(env.DATA_DIR);
let core: string;
let campaign: string;
let elsewhere: string;

const join = async (who: Who, campaignId: string, name: string, approve = true) => {
	const characterId = await seedCharacter(people[who].user, core, name);
	await joinCampaign(db, storage, people[who].user, campaignId, { characterId });
	if (approve) await approveRequest(db, storage, people.admin.user, campaignId, characterId);
	return characterId;
};

beforeAll(async () => {
	for (const who of ['owner', 'gm', 'member', 'requester', 'otherGm', 'outsider'] as const)
		people[who] = await signedIn(who === 'gm' ? 'gamemaster' : who);
	people.admin = await signedIn('admin', 'admin');
	core = await seedRules();
	const settings = { description: '', visibility: 'public', rulesetId: '' };
	campaign = await createCampaign(db, people.gm.user, { ...settings, name: 'Here' });
	elsewhere = await createCampaign(db, people.otherGm.user, { ...settings, name: 'Elsewhere' });
	await join('member', campaign, 'Fixer');
	await join('requester', campaign, 'Hopeful', false);
});
afterAll(cleanup);

/** Whether the route treats the character as one that does not exist. */
async function refused(route: string, who: Who, id: string, o: CallOptions) {
	const result = await call(routes[route], { ...people[who], ...o, params: { id, ...o.params } });
	if (result instanceof Response) return result.status === 404;
	const r = result as { error?: number; data?: { portraitError?: string } };
	// Adding a portrait answers on its form instead of with an error page.
	return r.error === 404 || r.data?.portraitError === 'Character not found.';
}

it('has a rule for every route of a character', () => {
	expect(Object.keys(routes).sort()).toEqual(
		[...Object.keys(editors), ...Object.keys(owners), ...byEffect].sort()
	);
});

const strangers: Who[] = ['member', 'requester', 'otherGm', 'outsider'];
describe.each([
	['the owner, the GM and admins', editors, ['owner', 'gm', 'admin'], strangers],
	['the owner and admins', owners, ['owner', 'admin'], ['gm', ...strangers]]
] as [string, Record<string, CallOptions>, Who[], Who[]][])('only %s', (_, rules, may, mayNot) => {
	it.each(Object.entries(rules))('%s', async (route, o) => {
		const target = await join('owner', campaign, 'Target');
		for (const who of mayNot)
			expect([who, await refused(route, who, target, o)]).toEqual([who, true]);
		// Each on a character of its own, since the route may change or delete it.
		for (const who of may) {
			const id = await join('owner', campaign, 'Grit');
			expect([who, await refused(route, who, id, o)]).toEqual([who, false]);
		}
	});
});

it('leaves portraits and share links alone for those who may not change them', async () => {
	const id = await join('owner', campaign, 'Pretty');
	const run = (who: Who, name: string, form: CallOptions['form']) =>
		call(routes[`${page} ?/${name}`], { ...people[who], params: { id }, form });
	await run('owner', 'portrait', { portrait: png });
	await run('owner', 'portrait', { portrait: png });
	await run('owner', 'share', {});
	const state = async () => {
		const x = (await call(routes[`${page} load`], { ...people.owner, params: { id } })) as {
			shares: { id: string }[];
			portraits: { id: string; main: boolean }[];
		};
		return { shares: x.shares, portraits: x.portraits };
	};
	const before = await state();
	const [first, second] = before.portraits;
	const image = (who: Who) =>
		refused(`${page}/portraits/[pid] GET`, who, id, { params: { pid: second.id } });
	for (const who of strangers) {
		await run(who, 'mainPortrait', { portraitId: second.id });
		await run(who, 'removePortrait', { portraitId: first.id });
		expect([who, await image(who)]).toEqual([who, true]);
	}
	for (const who of ['gm', ...strangers] as Who[])
		await run(who, 'unshare', { share: before.shares[0].id });
	expect(await state()).toEqual(before);

	expect(await image('gm')).toBe(false);
	await run('gm', 'mainPortrait', { portraitId: second.id });
	expect((await state()).portraits.find((p) => p.main)?.id).toBe(second.id);
	await run('gm', 'removePortrait', { portraitId: first.id });
	expect((await state()).portraits.map((p) => p.id)).toEqual([second.id]);
	await run('owner', 'unshare', { share: before.shares[0].id });
	expect((await state()).shares).toEqual([]);
});

it('gives the GM nothing before approval, and nothing after the character leaves', async () => {
	const id = await join('owner', campaign, 'Shy', false);
	const all = Object.entries({ ...editors, ...owners });
	const open = async () => {
		const names: string[] = [];
		for (const [route, o] of all) if (!(await refused(route, 'gm', id, o))) names.push(route);
		return names;
	};
	expect(await open()).toEqual([]);
	await approveRequest(db, storage, people.gm.user, campaign, id);
	expect(await getCharacter(db, people.gm.user, id)).toBeDefined();
	await removeFromCampaign(db, people.owner.user, campaign, id);
	expect(await open()).toEqual([]);
});

describe('the campaign itself', () => {
	const seen = async (who: Who) => (await viewCampaign(db, people[who].user, campaign))!;

	it('shows each only what is theirs to see', async () => {
		const id = await join('owner', campaign, 'Listed');
		for (const who of ['gm', 'admin'] as const) {
			const v = await seen(who);
			expect(v).toMatchObject({ manages: true, inviteToken: expect.any(String) as unknown });
			expect(v.characters.find((c) => c.name === 'Hopeful')).toMatchObject({
				pending: true,
				player: 'requester'
			});
		}
		for (const who of ['owner', 'member', 'requester', 'otherGm', 'outsider'] as const)
			expect(await seen(who)).toMatchObject({ manages: false, inviteToken: null });
		const member = await seen('member');
		expect(member.characters.find((c) => c.id === id)).toMatchObject({ player: null });
		// Requests are between their player and the GM.
		expect(member.characters.some((c) => c.pending)).toBe(false);
		expect((await seen('requester')).characters).toMatchObject([{ name: 'Hopeful', mine: true }]);
		for (const who of ['otherGm', 'outsider'] as const)
			expect((await seen(who)).characters).toEqual([]);
	});

	it('shows a waiting character’s portrait and the number of requests to few', async () => {
		const id = await join('requester', elsewhere, 'Face', false);
		await call(routes[`${page} ?/portrait`], {
			...people.requester,
			params: { id },
			form: { portrait: png }
		});
		const portraitFor = async (who: Who) =>
			(await viewCampaign(db, people[who].user, elsewhere))!.characters.find((c) => c.id === id)
				?.portrait;
		// The GM may not open the character yet, so its portrait waits too.
		expect(await portraitFor('otherGm')).toBe(false);
		expect(await portraitFor('requester')).toBe(true);
		expect(await portraitFor('admin')).toBe(true);
		const requests = async (who: Who) =>
			(await listCampaigns(db, people[who].user)).find((c) => c.id === elsewhere)?.requests;
		expect(await requests('otherGm')).toBe(1);
		for (const who of ['gm', 'requester', 'outsider'] as const) expect(await requests(who)).toBe(0);
	});

	it('is managed by its GM and admins only', async () => {
		const id = await join('requester', campaign, 'Waiting', false);
		const form = { name: 'Taken', description: '', visibility: 'private', rulesetId: '' };
		const before = await db.select().from(schema.campaigns);
		for (const who of ['owner', 'member', 'requester', 'otherGm', 'outsider'] as const)
			for (const name of ['update', 'resetLink', 'approve', 'delete'] as const)
				expect([
					who,
					name,
					await call(campaignPage.actions[name], {
						...people[who],
						params: { id: campaign },
						form: { ...form, characterId: id }
					})
				]).toEqual([who, name, { error: 404, message: 'Campaign not found.' }]);
		expect(await db.select().from(schema.campaigns)).toEqual(before);
		expect(await getCharacter(db, people.gm.user, id)).toBeUndefined();
	});

	it('does not let a GM reach into another campaign through their own', async () => {
		const waiting = await join('owner', campaign, 'Wanted', false);
		const inside = await join('owner', campaign, 'Inside');
		await expect(
			approveRequest(db, storage, people.otherGm.user, elsewhere, waiting)
		).rejects.toThrow(/no longer there/);
		await expect(removeFromCampaign(db, people.otherGm.user, elsewhere, inside)).rejects.toThrow(
			/not in the campaign/
		);
		expect(await getCharacter(db, people.otherGm.user, waiting)).toBeUndefined();
		expect(await getCharacter(db, people.gm.user, inside)).toBeDefined();
	});

	it('lets a character into one campaign when two are joined at once', async () => {
		const characterId = await seedCharacter(people.owner.user, core, 'Twice');
		const results = await Promise.allSettled(
			[campaign, elsewhere].map((c) =>
				joinCampaign(db, storage, people.owner.user, c, { characterId })
			)
		);
		expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
	});

	it('lets the GM decline a request', async () => {
		const id = await join('outsider', campaign, 'Nobody', false);
		await removeFromCampaign(db, people.gm.user, campaign, id);
		expect((await seen('gm')).characters.some((c) => c.id === id)).toBe(false);
	});
});

it('needs a login everywhere', async () => {
	for (const [name, handler] of Object.entries(campaignPage.actions))
		expect([name, await call(handler, { params: { id: campaign }, form: {} })]).toEqual([
			name,
			{ redirect: '/login' }
		]);
	expect(await call(campaignPage.load, { params: { id: campaign } })).toEqual({
		redirect: '/login'
	});
});
