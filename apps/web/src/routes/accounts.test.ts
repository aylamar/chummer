// SPDX-License-Identifier: GPL-3.0-or-later
// First-run setup, login, sign-up, logout and the account page, in the order a new server sees them.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addressLimiter, loginLimiter } from '#lib/server/rate-limit.ts';
import {
	auditActions,
	call,
	cleanup,
	cookies,
	db,
	env,
	PASSWORD,
	signedIn
} from '#lib/server/test-app.ts';
import { getSettings } from '#lib/server/user-settings.ts';
import { createInvite, findUsableInvite, findUserByUsername } from '#lib/server/users.ts';
import * as account from './account/+page.server.ts';
import { GET as healthz } from './healthz/+server.ts';
import * as login from './login/+page.server.ts';
import * as logout from './logout/+page.server.ts';
import * as setup from './setup/+page.server.ts';
import * as signup from './signup/+page.server.ts';

vi.mock('$app/env/private', async () => (await import('#lib/server/test-app.ts')).env);
vi.mock('$app/server', async () => (await import('#lib/server/test-app.ts')).appServer);

const SESSION = 'better-auth.session_token';

beforeEach(() => {
	env.REGISTRATION = 'invite';
});
afterAll(cleanup);

describe('first run', () => {
	const post = (form: Record<string, string>) => call(setup.actions.default, { form });

	it('sends everyone to setup until there is an admin', async () => {
		expect(await call(login.load)).toEqual({ redirect: '/setup' });
		expect(await call(signup.load)).toEqual({ redirect: '/setup' });
		expect(await call(setup.load)).toEqual({});
		expect(
			await call(signup.actions.default, {
				form: { username: 'early', password: PASSWORD, confirm: PASSWORD }
			})
		).toMatchObject({ status: 403, data: { message: 'This server has not been set up yet.' } });
	});

	it('creates the admin once and signs them in', async () => {
		expect(await post({ username: 'boss', password: PASSWORD, confirm: 'other' })).toMatchObject({
			status: 400,
			data: { username: 'boss', message: 'The passwords do not match.' }
		});
		expect(await post({ username: 'boss', password: 'short', confirm: 'short' })).toMatchObject({
			status: 400,
			data: { message: 'Password must be at least 8 characters.' }
		});
		expect(await post({ username: ' boss ', password: PASSWORD, confirm: PASSWORD })).toEqual({
			redirect: '/admin/users'
		});
		expect(cookies.get(SESSION)).toBeTruthy();
		expect((await findUserByUsername(db, 'boss'))?.role).toBe('admin');

		// Setup is closed from now on.
		expect(await call(setup.load)).toEqual({ redirect: '/login' });
		expect(await post({ username: 'second', password: PASSWORD, confirm: PASSWORD })).toEqual({
			redirect: '/login'
		});
		expect(await findUserByUsername(db, 'second')).toBeUndefined();
	});
});

describe('login', () => {
	const post = (username: string, password: string, o: { url?: string; address?: string } = {}) =>
		call(login.actions.default, { form: { username, password }, ...o });

	it('signs in and goes to the page asked for, if it is on this site', async () => {
		expect(await post('Boss', PASSWORD, { url: '/login?next=/rules' })).toEqual({
			redirect: '/rules'
		});
		expect(cookies.get(SESSION)).toBeTruthy();
		expect(await post('boss', PASSWORD, { url: '/login?next=//evil.example' })).toEqual({
			redirect: '/characters'
		});
	});

	it('has nothing to show someone who is signed in', async () => {
		expect(await call(login.load)).toEqual({});
		const { user } = await signedIn('visitor');
		expect(await call(login.load, { user, url: '/login?next=/rules' })).toEqual({
			redirect: '/rules'
		});
	});

	it('does not say whether the name or the password was wrong', async () => {
		const wrong = { status: 400, data: { message: 'Wrong username or password.' } };
		expect(await post('boss', 'not the password')).toMatchObject(wrong);
		expect(await post('nobody', 'not the password')).toMatchObject(wrong);
		expect(cookies.get(SESSION)).toBeUndefined();
		expect(await post('boss', '')).toMatchObject({
			status: 400,
			data: { message: 'Enter your username and password.' }
		});
	});

	it('stops guessing at one account, even with the right password', async () => {
		const address = '192.0.2.10';
		for (let i = 0; i < 10; i++)
			expect(await post('boss', 'wrong password', { address })).toMatchObject({ status: 400 });
		expect(await post('BOSS', PASSWORD, { address })).toMatchObject({
			status: 429,
			data: {
				message: expect.stringMatching(
					/^Too many failed attempts\. Try again in 1[45] min/
				) as unknown
			}
		});
		// Someone else at another address still gets in.
		expect(await post('boss', PASSWORD, { address: '192.0.2.11' })).toHaveProperty('redirect');
	});

	it('stops guessing at many accounts from one address', async () => {
		const address = '192.0.2.20';
		for (let i = 0; i < 49; i++) addressLimiter.fail(address);
		expect(await post('nobody', 'a guess', { address })).toMatchObject({ status: 400 });
		expect(await post('boss', PASSWORD, { address })).toMatchObject({ status: 429 });
	});

	it('forgets the failures of someone who then gets in', async () => {
		const address = '192.0.2.30';
		for (let i = 0; i < 9; i++) loginLimiter.fail(`${address}|boss`);
		expect(await post('boss', PASSWORD, { address })).toHaveProperty('redirect');
		expect(await post('boss', 'wrong password', { address })).toMatchObject({ status: 400 });
	});
});

describe('sign-up', () => {
	const post = (username: string, invite = '', o: Record<string, string> = {}) =>
		call(signup.actions.default, {
			form: { username, password: PASSWORD, confirm: PASSWORD, invite, ...o }
		});
	const invited = async () => {
		const boss = await findUserByUsername(db, 'boss');
		return (await createInvite(db, { createdBy: boss.id })).token;
	};

	it('says on the page whether the invite is good', async () => {
		const token = await invited();
		expect(await call(signup.load, { url: `/signup?invite=${token}` })).toEqual({
			allowed: true,
			reason: null,
			invite: token
		});
		expect(await call(signup.load)).toMatchObject({
			allowed: false,
			reason: 'Sign-up needs an invite link from an admin.'
		});
		const { user } = await signedIn('member');
		expect(await call(signup.load, { user })).toEqual({ redirect: '/characters' });
	});

	it('uses an invite for one account', async () => {
		const token = await invited();
		expect(await post('Alice', token)).toEqual({ redirect: '/characters' });
		expect(cookies.get(SESSION)).toBeTruthy();
		expect(await findUserByUsername(db, 'alice')).toMatchObject({
			role: 'user',
			displayUsername: 'Alice'
		});
		expect(await auditActions()).toContain('user.signup');
		expect(await post('mallory', token)).toMatchObject({ status: 403 });
		expect(await findUserByUsername(db, 'mallory')).toBeUndefined();
	});

	it('leaves the invite usable when the sign-up fails', async () => {
		const token = await invited();
		expect(await post('no spaces', token)).toMatchObject({ status: 400 });
		expect(await post('carol', token, { confirm: 'different' })).toMatchObject({
			status: 400,
			data: { message: 'The passwords do not match.' }
		});
		expect(await post('ALICE', token)).toMatchObject({
			status: 400,
			data: { username: 'ALICE', message: 'That username is taken.' }
		});
		expect(await findUsableInvite(db, token)).toBeTruthy();
	});

	it('follows the REGISTRATION setting', async () => {
		env.REGISTRATION = 'closed';
		expect(await post('dave', await invited())).toMatchObject({
			status: 403,
			data: { message: 'Sign-up is closed on this server.' }
		});
		env.REGISTRATION = 'open';
		expect(await post('dave')).toEqual({ redirect: '/characters' });
	});

	it('limits the accounts that one address makes where anyone can sign up', async () => {
		env.REGISTRATION = 'open';
		const from = (username: string, address: string) =>
			call(signup.actions.default, {
				address,
				form: { username, password: PASSWORD, confirm: PASSWORD }
			});
		// A sign-up that fails does not count.
		expect(await from('dave', '198.51.100.7')).toMatchObject({ status: 400 });
		const all = await Promise.all(
			Array.from({ length: 11 }, (_, i) => from(`crowd${i}`, '198.51.100.7'))
		);
		expect(all.filter((r) => (r as { redirect?: string }).redirect)).toHaveLength(10);
		expect(all.find((r) => (r as { status?: number }).status)).toMatchObject({
			status: 429,
			data: { message: expect.stringContaining('Too many new accounts') as unknown }
		});
		expect(await from('neighbour', '198.51.100.8')).toHaveProperty('redirect');
		env.REGISTRATION = 'invite';
		const invite = await invited();
		expect(await post('guest', invite)).toHaveProperty('redirect');
	});
});

describe('account', () => {
	it('changes the password after checking the current one', async () => {
		const erin = await signedIn('erin');
		const post = (current: string, password: string, confirm = password) =>
			call(account.actions.password, { ...erin, form: { current, password, confirm } });
		expect(await post(PASSWORD, 'short')).toMatchObject({ status: 400 });
		expect(await post(PASSWORD, 'new password', 'typo')).toMatchObject({
			status: 400,
			data: { message: 'The passwords do not match.' }
		});
		expect(await post('wrong one', 'new password')).toMatchObject({
			status: 400,
			data: { message: 'Your current password is not right.' }
		});
		expect(await post(PASSWORD, 'new password')).toEqual({ ok: true });
		expect(await auditActions()).toContain('user.password');
		const enter = (password: string) =>
			call(login.actions.default, { form: { username: 'erin', password } });
		expect(await enter(PASSWORD)).toMatchObject({ status: 400 });
		expect(await enter('new password')).toHaveProperty('redirect');
	});

	it('limits guesses at the current password', async () => {
		const frank = await signedIn('frank');
		for (let i = 0; i < 10; i++) loginLimiter.fail(`password|${frank.user.id}`);
		const form = { current: PASSWORD, password: 'new password', confirm: 'new password' };
		expect(await call(account.actions.password, { ...frank, form })).toMatchObject({ status: 429 });
	});

	it('saves the theme with the account and leaves the other settings alone', async () => {
		const heidi = await signedIn('heidi', 'admin');
		const choose = (theme: string) => call(account.actions.settings, { ...heidi, form: { theme } });
		expect(await getSettings(db, heidi.user.id)).toMatchObject({ spoilers: false, theme: null });
		await call(account.actions.spoilers, { ...heidi, form: { show: 'yes' } });
		expect(await choose('dark')).toEqual({ saved: true });
		expect(await choose('pink')).toMatchObject({ status: 400 });
		expect(await getSettings(db, heidi.user.id)).toMatchObject({ spoilers: true, theme: 'dark' });
		expect(await choose('system')).toEqual({ saved: true });
		expect(await getSettings(db, heidi.user.id)).toMatchObject({ spoilers: true, theme: 'system' });
	});

	it('is for signed-in users only', async () => {
		expect(await call(account.load)).toEqual({ redirect: '/login' });
		expect(await call(account.actions.password, { form: {} })).toEqual({ redirect: '/login' });
		expect(await call(account.actions.settings, { form: {} })).toEqual({ redirect: '/login' });
	});
});

describe('logout', () => {
	it('ends the session', async () => {
		const grace = await signedIn('grace');
		expect(await call(logout.load, grace)).toEqual({ redirect: '/' });
		expect(await call(logout.actions.default, { ...grace, form: {} })).toEqual({
			redirect: '/login'
		});
		const { auth } = await import('#lib/server/auth.ts');
		expect(await auth.api.getSession({ headers: new Headers(grace.headers) })).toBeNull();
	});
});

describe('health check', () => {
	it('answers 503 when the database is gone', async () => {
		expect(((await call(healthz)) as Response).status).toBe(200);
		const module = await import('#lib/server/db/index.ts');
		const query = vi.spyOn(module.db, 'execute').mockRejectedValueOnce(new Error('no database'));
		expect(((await call(healthz)) as Response).status).toBe(503);
		query.mockRestore();
	});
});
