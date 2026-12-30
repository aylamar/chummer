// SPDX-License-Identifier: GPL-3.0-or-later
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
	auditActions,
	call,
	cleanup,
	db,
	env,
	file,
	PASSWORD,
	RULES,
	seedCharacter,
	signedIn,
	zip,
	type CallOptions
} from '#lib/server/test-app.ts';
import { findUserByUsername, listInvites } from '#lib/server/users.ts';
import * as login from '../login/+page.server.ts';
import * as characters from './characters/+page.server.ts';
import * as data from './data/+page.server.ts';
import * as users from './users/+page.server.ts';

vi.mock('$app/env/private', async () => (await import('#lib/server/test-app.ts')).env);
vi.mock('$app/server', async () => (await import('#lib/server/test-app.ts')).appServer);

type Session = Awaited<ReturnType<typeof signedIn>>;
let boss: Session;
let alice: Session;

beforeAll(async () => {
	boss = await signedIn('boss', 'admin');
	alice = await signedIn('alice');
});
afterAll(cleanup);

describe('admin routes', () => {
	const actions = Object.entries({ ...users.actions, ...data.actions });
	const loads = Object.entries({ users, data, characters }).map(([k, v]) => [k, v.load] as const);

	it.each([...loads, ...actions])('%s is for admins only', async (_, handler) => {
		const form = { userId: boss.user.id, password: PASSWORD, id: 'x', token: 'x' };
		expect(await call(handler, { ...alice, form })).toEqual({
			error: 403,
			message: 'Admins only'
		});
		expect(await call(handler, { form })).toEqual({ redirect: '/login' });
	});
});

describe('users', () => {
	const act = (name: string, form: CallOptions['form']) =>
		call(users.actions[name], { ...boss, form });
	const enter = (username: string, password: string) =>
		call(login.actions.default, { form: { username, password } });
	const roleOf = async (name: string) => (await findUserByUsername(db, name))?.role;

	it('creates accounts and finds them', async () => {
		expect(await act('create', { username: 'bob', password: PASSWORD, role: 'user' })).toEqual({
			ok: true,
			action: 'admin.user.create'
		});
		expect(await act('create', { username: 'b', password: PASSWORD })).toMatchObject({
			status: 400,
			data: { username: 'b', message: 'Username must be 3 to 32 characters.' }
		});
		expect(await act('create', { username: 'bob', password: PASSWORD })).toMatchObject({
			status: 400
		});
		expect(await call(users.load, { ...boss, url: '/admin/users?q=bo' })).toMatchObject({
			q: 'bo',
			me: boss.user.id,
			users: [{ username: 'bob' }, { username: 'boss' }]
		});
	});

	it('disables an account and lets it back in', async () => {
		const userId = (await findUserByUsername(db, 'bob')).id;
		expect(await act('ban', { userId })).toMatchObject({ ok: true });
		expect(await enter('bob', PASSWORD)).toMatchObject({
			status: 400,
			data: { message: 'This account has been disabled.' }
		});
		expect(await act('unban', { userId })).toMatchObject({ ok: true });
		expect(await enter('bob', PASSWORD)).toHaveProperty('redirect');
	});

	it('changes roles; anything but "admin" is a normal user', async () => {
		const userId = (await findUserByUsername(db, 'bob')).id;
		expect(await act('setRole', { userId, role: 'admin' })).toMatchObject({ ok: true });
		expect(await roleOf('bob')).toBe('admin');
		expect(await act('setRole', { userId, role: 'owner' })).toMatchObject({ ok: true });
		expect(await roleOf('bob')).toBe('user');
	});

	it('resets a password and ends the sessions of the account', async () => {
		const carol = await signedIn('carol');
		const userId = carol.user.id;
		expect(await act('resetPassword', { userId, password: 'short' })).toMatchObject({
			status: 400
		});
		expect(await act('resetPassword', { userId, password: 'new password' })).toMatchObject({
			ok: true
		});
		const { auth } = await import('#lib/server/auth.ts');
		expect(await auth.api.getSession({ headers: new Headers(carol.headers) })).toBeNull();
		expect(await enter('carol', PASSWORD)).toMatchObject({ status: 400 });
		expect(await enter('carol', 'new password')).toHaveProperty('redirect');
	});

	it('does not let admins lock themselves out', async () => {
		const userId = boss.user.id;
		expect(await act('ban', { userId })).toMatchObject({ status: 400 });
		expect(await act('delete', { userId })).toMatchObject({ status: 400 });
		expect(await act('setRole', { userId, role: 'user' })).toMatchObject({ status: 400 });
		expect(await roleOf('boss')).toBe('admin');
	});

	it('deletes an account', async () => {
		const userId = (await findUserByUsername(db, 'carol')).id;
		expect(await act('delete', { userId })).toMatchObject({ ok: true });
		expect(await findUserByUsername(db, 'carol')).toBeUndefined();
	});

	it('reports what went wrong and logs only what worked', async () => {
		const before = (await auditActions()).filter((a) => a === 'admin.user.role').length;
		expect(await act('setRole', { userId: 'nobody', role: 'admin' })).toMatchObject({
			status: 400,
			data: { action: 'admin.user.role' }
		});
		const log = await auditActions();
		expect(log.filter((a) => a === 'admin.user.role')).toHaveLength(before);
		expect(log).toEqual(
			expect.arrayContaining([
				'admin.user.create',
				'admin.user.ban',
				'admin.user.unban',
				'admin.user.password',
				'admin.user.delete'
			])
		);
	});

	it('makes invite links and takes them back', async () => {
		expect(await act('invite', { note: ' For Dave ' })).toMatchObject({ ok: true });
		const [{ token }] = await listInvites(db);
		const page = () => call(users.load, boss);
		expect(await page()).toMatchObject({
			registration: 'invite',
			invites: [{ token, note: 'For Dave', url: `${env.ORIGIN}/signup?invite=${token}` }]
		});
		await act('revokeInvite', { token });
		expect(await page()).toMatchObject({ invites: [] });
	});
});

describe('rules data', () => {
	const act = (name: string, form: CallOptions['form']) =>
		call(data.actions[name], { ...boss, form });
	const page = async () =>
		(await call(data.load, boss)) as {
			packs: { id: string; kind: string; name: string }[];
			rulesets: Record<string, unknown>[];
			books: unknown[];
		};
	const settings = file(
		'table.xml',
		'<settings><id>00000000-0000-0000-0000-000000000000</id><name>My Table</name><buildmethod>SumtoTen</buildmethod><karmacost><karmaattribute>4</karmaattribute></karmacost></settings>'
	);

	it('starts empty', async () => {
		expect(await page()).toMatchObject({ packs: [], rulesets: [], books: [] });
	});

	it('takes a zip of rules data, once', async () => {
		const upload = (f: File) => act('upload', { file: f });
		expect(await upload(file('empty.zip', ''))).toMatchObject({
			status: 400,
			data: { message: 'Choose a zip file to upload.' }
		});
		expect(await upload(file('x.zip', 'not a zip'))).toMatchObject({ status: 400 });
		expect(await upload(file('data.zip', zip(RULES)))).toMatchObject({
			ok: true,
			message: 'Added base data "data".'
		});
		expect(await upload(file('data.zip', zip(RULES)))).toMatchObject({
			message: '"data" was already uploaded.'
		});
		expect((await auditActions()).filter((a) => a === 'admin.pack.upload')).toHaveLength(1);
		expect(await page()).toMatchObject({
			packs: [{ kind: 'base', name: 'data' }],
			books: [{ code: 'SR5', name: 'Core' }]
		});
	});

	it('saves a ruleset and compiles it', async () => {
		const basePackId = (await page()).packs[0].id;
		const form = { name: 'Core', basePackId, books: 'SR5', defaultBuildMethod: 'Karma' };
		expect(await act('saveRuleset', { ...form, name: '' })).toMatchObject({ status: 400 });
		expect(await act('saveRuleset', form)).toMatchObject({
			ok: true,
			message: 'Saved and compiled "Core".'
		});
		const [ruleset] = (await page()).rulesets;
		expect(ruleset).toMatchObject({
			name: 'Core',
			isDefault: true,
			enabledBooks: ['SR5'],
			defaultBuildMethod: 'Karma',
			settingsFileName: null,
			report: { parseErrors: [], customParseErrors: [] }
		});
		expect(await act('compile', { id: ruleset.id as string })).toMatchObject({
			message: 'Already up to date.'
		});
		expect(await act('compile', { id: 'nope' })).toMatchObject({ status: 400 });
	});

	it('says what of the custom data went wrong', async () => {
		const xml = (body: string) => `<chummer><gears>${body}</gears></chummer>`;
		await act('upload', {
			file: file(
				'house.zip',
				zip({
					'house/amend_a_gear.xml': xml('<gear><name>Nothing</name><cost>1</cost></gear>'),
					'house/amend_b_gear.xml': '<chummer>',
					'house/custom_a_nofile.xml': xml('')
				})
			)
		});
		const { packs } = await page();
		const basePackId = packs.find((p) => p.kind === 'base')!.id;
		const customPackIds = packs.find((p) => p.kind === 'custom')!.id;
		const name = 'Broken';
		await act('saveRuleset', { name, basePackId, customPackIds, defaultBuildMethod: 'Karma' });
		const broken = (await page()).rulesets.find((r) => r.name === name)!;
		expect(broken.report).toMatchObject({
			parseErrors: [],
			unmatched: ["house/amend_a_gear.xml: unmatched /chummer/gears/gear[name = 'Nothing']"],
			orphans: ['house/custom_a_nofile.xml'],
			customParseErrors: [expect.stringMatching(/^house\/amend_b_gear\.xml: Unclosed <chummer>/)],
			ignoredSettings: []
		});
		await act('deleteRuleset', { id: broken.id as string });
		await act('deletePack', { id: customPackIds });
	});

	it('keeps, replaces or removes the settings file of a ruleset', async () => {
		const read = await act('readSettings', { settings });
		expect(read).toMatchObject({ ok: true, draft: { name: 'My Table' } });
		expect(await act('readSettings', { settings: file('x.xml', '') })).toMatchObject({
			status: 400
		});
		expect(await act('readSettings', { settings: file('x.xml', '<other/>') })).toMatchObject({
			status: 400
		});

		const { packs, rulesets } = await page();
		const save = async (extra: Record<string, string>) => {
			const form = { id: rulesets[0].id as string, name: 'Core', basePackId: packs[0].id };
			expect(await act('saveRuleset', { ...form, ...extra })).toMatchObject({ ok: true });
			return (await page()).rulesets[0].settingsFileName;
		};
		const settingsXml = await settings.text();
		expect(await save({ settingsXml, settingsFileName: 'table.xml' })).toBe('table.xml');
		expect(await save({})).toBe('table.xml');
		expect(await save({ removeSettings: 'on' })).toBeNull();
	});

	it('deletes a pack only when no ruleset uses it', async () => {
		const { packs, rulesets } = await page();
		const rulesetId = rulesets[0].id as string;
		expect(await act('deletePack', { id: packs[0].id })).toMatchObject({ status: 400 });
		const id = await seedCharacter(alice.user, rulesetId, 'Grit');

		expect(await act('deleteRuleset', { id: rulesetId })).toMatchObject({ ok: true });
		expect(await act('deletePack', { id: packs[0].id })).toMatchObject({ ok: true });
		expect(await page()).toMatchObject({ packs: [], rulesets: [] });
		// The characters of the ruleset stay.
		expect(await call(characters.load, boss)).toMatchObject({ characters: [{ id }] });
	});
});

describe('characters of all users', () => {
	it('counts them and filters by owner and name', async () => {
		expect(await call(characters.load, boss)).toMatchObject({
			stats: { characters: 1, career: 1, owners: 1 },
			characters: [{ name: 'Grit', ownerName: 'alice' }],
			owners: [{ username: 'alice' }, { username: 'bob' }, { username: 'boss' }]
		});
		const url = `/admin/characters?owner=${boss.user.id}`;
		expect(await call(characters.load, { ...boss, url })).toMatchObject({ characters: [] });
		expect(await call(characters.load, { ...boss, url: '/admin/characters?q=zz' })).toMatchObject({
			characters: []
		});
	});
});
