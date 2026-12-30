// SPDX-License-Identifier: GPL-3.0-or-later
// The page after logging in: each choice, what it remembers, and what happens when that is gone.
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createCampaign, deleteCampaign } from '#lib/server/campaigns.ts';
import { deleteCharacter } from '#lib/server/characters.ts';
import {
	call,
	cleanup,
	db,
	PASSWORD,
	requestEvent,
	seedCharacter,
	seedRules,
	signedIn
} from '#lib/server/test-app.ts';
import { getSettings } from '#lib/server/user-settings.ts';
import type { Choices } from '#lib/settings.ts';
import * as account from './account/+page.server.ts';
import { POST as visited } from './api/visited/+server.ts';
import * as login from './login/+page.server.ts';

vi.mock('$app/env/private', async () => (await import('#lib/server/test-app.ts')).env);
vi.mock('$app/server', async () => (await import('#lib/server/test-app.ts')).appServer);

let ann: Awaited<ReturnType<typeof signedIn>>;
let rules: string;
const settings = { name: 'Seattle', description: '', visibility: 'private', rulesetId: '' };

beforeAll(async () => {
	ann = await signedIn('ann');
	rules = await seedRules();
});
afterAll(cleanup);

const choose = (start: Choices['start']) =>
	call(account.actions.settings, { ...ann, form: { start } });
const open = async (page: unknown, as: Partial<typeof ann> = ann) =>
	call(visited, { ...as, json: { page } });
/** Where logging in leads. */
const enter = async (url = '/login') =>
	(
		(await call(login.actions.default, {
			url,
			form: { username: 'ann', password: PASSWORD }
		})) as { redirect: string }
	).redirect;

it('opens Characters until another page is chosen, and the page that asked for a login first', async () => {
	expect(await enter()).toBe('/characters');
	await choose('home');
	expect(await enter()).toBe('/');
	expect(await enter('/login?next=/rules')).toBe('/rules');
	expect(await enter('/login?next=//evil.example')).toBe('/');
	expect(await call(login.load, { ...ann, url: '/login' })).toEqual({ redirect: '/' });
});

it('opens the character that was open last, or else the one changed last', async () => {
	await choose('character');
	expect(await enter()).toBe('/');
	const first = await seedCharacter(ann.user, rules, 'First');
	const second = await seedCharacter(ann.user, rules, 'Second');
	expect(await enter()).toBe(`/characters/${second}`);
	await open(`/characters/${first}/career?tab=gear`);
	await open('/characters/new');
	await open('/rules');
	expect(await enter()).toBe(`/characters/${first}`);
	await deleteCharacter(db, ann.user, first);
	expect(await enter()).toBe(`/characters/${second}`);
	// Someone else's is not opened, whatever the browser says.
	const bob = await signedIn('bob');
	const other = await seedCharacter(bob.user, rules, 'Other');
	await open(`/characters/${other}`);
	expect(await enter()).toBe(`/characters/${second}`);
});

it('opens a campaign or its GM screen', async () => {
	await choose('gm');
	expect(await enter()).toBe('/');
	expect(await call(account.load, ann)).toMatchObject({ runsCampaign: false });
	const old = await createCampaign(db, ann.user, settings);
	const latest = await createCampaign(db, ann.user, { ...settings, name: 'Berlin' });
	expect(await call(account.load, ann)).toMatchObject({ runsCampaign: true });
	expect(await enter()).toBe(`/campaigns/${latest}/gm`);
	await open(`/campaigns/${old}/calendar`);
	expect(await enter()).toBe(`/campaigns/${old}/gm`);
	await choose('campaign');
	expect(await enter()).toBe(`/campaigns/${old}`);
	await deleteCampaign(db, ann.user, old);
	expect(await enter()).toBe(`/campaigns/${latest}`);
	await deleteCampaign(db, ann.user, latest);
	expect(await enter()).toBe('/');
});

it('goes back to the page that was open last while it is there', async () => {
	await choose('last');
	const back = async (page: string) => {
		await open(page);
		return enter();
	};
	expect(await back('/rules?q=sword')).toBe('/rules?q=sword');
	// The account page is where people log out, and the rest is not a page to come back to.
	for (const page of [
		'/account',
		'/campaigns/invite/x',
		'//evil.example',
		'x',
		`/${'x'.repeat(600)}`
	])
		expect(await back(page)).toBe('/rules?q=sword');
	expect(await back('/admin/users')).toBe('/');
	expect(await back('/characters/gone')).toBe('/');
	const campaign = await createCampaign(db, ann.user, settings);
	expect(await back(`/campaigns/${campaign}/gm`)).toBe(`/campaigns/${campaign}/gm`);
	await deleteCampaign(db, ann.user, campaign);
	expect(await enter()).toBe('/');
	expect(await back('/notes/trash')).toBe('/notes/trash');
	expect(await back('/notes/gone')).toBe('/');
	expect(await back('/notes')).toBe('/notes');
	// A player can open the campaign, but not the pages that are for its GM.
	const gm = await signedIn('gamemaster');
	const theirs = await createCampaign(db, gm.user, { ...settings, visibility: 'public' });
	expect(await back(`/campaigns/${theirs}/calendar`)).toBe(`/campaigns/${theirs}/calendar`);
	for (const below of ['gm', 'time']) expect(await back(`/campaigns/${theirs}/${below}`)).toBe('/');
});

it('remembers pages only while the start page needs them', async () => {
	await choose('last');
	await open('/rules');
	expect((await getSettings(db, ann.user.id)).visited.page).toBe('/rules');
	await choose('home');
	await open('/notes');
	expect((await getSettings(db, ann.user.id)).visited).toEqual({});
	expect(await open('/rules', {})).toMatchObject({ error: 401 });
	const { request } = requestEvent({ form: {} });
	const res = await visited({ request, locals: { user: ann.user } } as never);
	expect(res.status).toBe(204);
});
