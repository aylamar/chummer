// SPDX-License-Identifier: GPL-3.0-or-later
// Two-factor login from setup to turning it off, through the app's own routes.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as schema from '#lib/server/db/schema.ts';
import { loginLimiter } from '#lib/server/rate-limit.ts';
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
import { totp } from '#lib/server/test-totp.ts';
import * as account from './account/+page.server.ts';
import * as settings from './account/two-factor/+page.server.ts';
import * as users from './admin/users/+page.server.ts';
import * as login from './login/+page.server.ts';
import * as code from './login/two-factor/+page.server.ts';

vi.mock('$app/env/private', async () => (await import('#lib/server/test-app.ts')).env);
vi.mock('$app/server', async () => (await import('#lib/server/test-app.ts')).appServer);

type Session = Awaited<ReturnType<typeof signedIn>>;
const SESSION = 'better-auth.session_token';

/** The cookies the latest call left in the browser, as request headers. */
const browser = () => ({
	cookie: [...cookies]
		.filter(([, v]) => v)
		.map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
		.join('; ')
});
const isSignedIn = async (headers: Record<string, string>) => {
	const { auth } = await import('#lib/server/auth.ts');
	return !!(await auth.api.getSession({ headers: new Headers(headers) }));
};
const act = (name: string, who: Session, form: Record<string, string>) =>
	call(settings.actions[name], { ...who, form });

/** Turn it on for a new account. */
async function withTwoFactor(username: string) {
	const who = await signedIn(username);
	const { setup } = (await act('start', who, { password: PASSWORD })) as {
		setup: { secret: string; uri: string; qr: string };
	};
	const on = (await act('confirm', who, { code: totp(setup.secret) })) as { codes: string[] };
	return { old: who, who: { user: who.user, headers: browser() }, ...setup, codes: on.codes };
}
/** The password step. Returns the headers for the code step. */
async function enterPassword(username: string, url = '/login') {
	const result = await call(login.actions.default, { url, form: { username, password: PASSWORD } });
	return { result, headers: browser() };
}
const enterCode = (headers: Record<string, string>, value: string, url = '/login/two-factor') =>
	call(code.actions.default, { headers, url, form: { code: value } });
/** The app's next code, which counts already. The one that turned it on is used up. */
const later = (secret: string) => totp(secret, Date.now() + 30_000);
const wrong = (secret: string) => (totp(secret) === '000000' ? '111111' : '000000');

let boss: Session;
beforeAll(async () => {
	boss = await signedIn('boss', 'admin');
});
afterAll(cleanup);

describe('turning it on', () => {
	it('is off until a code from the app is confirmed', async () => {
		const ann = await signedIn('ann');
		expect(await call(settings.load, ann)).toEqual({ on: false });
		expect(await act('start', ann, { password: 'not it' })).toMatchObject({
			status: 400,
			data: { message: 'Your current password is not right.' }
		});
		const { setup } = (await act('start', ann, { password: PASSWORD })) as {
			setup: { secret: string; uri: string; qr: string };
		};
		expect(setup.uri).toContain('otpauth://totp/Chummer%20Web:ann?secret=');
		expect(setup.qr).toContain('data:image/svg+xml,');

		// Someone who stops here is not locked out.
		expect((await enterPassword('ann')).result).toEqual({ redirect: '/characters' });
		expect(await act('confirm', ann, { code: wrong(setup.secret) })).toMatchObject({ status: 400 });
		expect(await call(settings.load, ann)).toEqual({ on: false });

		const result = (await act('confirm', ann, { code: totp(setup.secret) })) as {
			codes: string[];
		};
		expect(result).toMatchObject({ turnedOn: true });
		expect(result.codes).toHaveLength(10);
		const headers = browser();
		expect(await call(settings.load, ann)).toEqual({ on: true });
		expect(await call(account.load, ann)).toMatchObject({ twoFactor: true });
		expect(await auditActions()).toContain('user.two-factor.on');
		// This browser stays logged in; sessions from before do not.
		expect(await isSignedIn(headers)).toBe(true);
		expect(await isSignedIn(ann.headers)).toBe(false);

		// An open session cannot start over or read the backup codes again.
		const now = { user: ann.user, headers };
		expect(await act('start', now, { password: PASSWORD })).toMatchObject({ status: 400 });
		expect(await act('confirm', now, { code: totp(setup.secret) })).toMatchObject({
			status: 400,
			data: { message: 'Two-factor login is already on.' }
		});
	});

	it('is for signed-in users, and limits guesses at the password', async () => {
		expect(await call(settings.load)).toEqual({ redirect: '/login' });
		for (const action of Object.values(settings.actions))
			expect(await call(action, { form: {} })).toEqual({ redirect: '/login' });
		const abe = await signedIn('abe');
		for (let i = 0; i < 10; i++) loginLimiter.fail(`password|${abe.user.id}`);
		expect(await act('start', abe, { password: PASSWORD })).toMatchObject({ status: 429 });
	});
});

describe('logging in', () => {
	it('gives no session for the password alone', async () => {
		const { secret } = await withTwoFactor('bea');
		const { result, headers } = await enterPassword('bea', '/login?next=/rules');
		expect(result).toEqual({ redirect: '/login/two-factor?next=%2Frules' });
		expect(cookies.get(SESSION)).toBeFalsy();
		expect(await isSignedIn(headers)).toBe(false);
		expect(await call(code.load, { headers })).toBeUndefined();

		expect(await enterCode(headers, '')).toMatchObject({ status: 400 });
		expect(await enterCode(headers, wrong(secret))).toMatchObject({
			status: 400,
			data: { message: expect.stringContaining('That code is not right') as unknown, again: false }
		});
		expect(cookies.get(SESSION)).toBeFalsy();
		expect(
			await enterCode(headers, later(secret), '/login/two-factor?next=//evil.example')
		).toEqual({ redirect: '/characters' });
		expect(await isSignedIn(browser())).toBe(true);
		// The password step is spent.
		expect(await enterCode(headers, totp(secret))).toMatchObject({ data: { again: true } });
	});

	it('takes each code from the app once', async () => {
		const { secret } = await withTwoFactor('amy');
		const used = { data: { message: expect.stringContaining('used before') as unknown } };
		// The one that turned it on.
		expect(await enterCode((await enterPassword('amy')).headers, totp(secret))).toMatchObject(used);
		expect(cookies.get(SESSION)).toBeFalsy();
		const value = later(secret);
		const logins = [(await enterPassword('amy')).headers, (await enterPassword('amy')).headers];
		// Sent at once, only one of them gets in.
		const results = await Promise.all(logins.map((headers) => enterCode(headers, value)));
		expect(results.filter((r) => (r as { redirect?: string }).redirect)).toHaveLength(1);
		expect(results.find((r) => (r as { status?: number }).status)).toMatchObject(used);
	});

	it('needs the password step first', async () => {
		expect(await call(code.load)).toEqual({ redirect: '/login' });
		expect(await enterCode({}, '123456')).toMatchObject({ status: 400, data: { again: true } });
		expect(await call(code.load, { ...boss, url: '/login/two-factor?next=/rules' })).toEqual({
			redirect: '/rules'
		});
	});

	it('takes each backup code once', async () => {
		const { codes } = await withTwoFactor('cal');
		const typed = codes[0].replace('-', ' ').toUpperCase();
		expect(await enterCode((await enterPassword('cal')).headers, typed)).toEqual({
			redirect: '/characters'
		});
		const second = await enterPassword('cal');
		expect(await enterCode(second.headers, codes[0])).toMatchObject({
			status: 400,
			data: { message: 'That backup code is not right, or was used before.' }
		});
		expect(await enterCode(second.headers, codes[1])).toEqual({ redirect: '/characters' });
	});

	it('stops guessing: five codes per login, then ten in a row lock the code step', async () => {
		const { secret } = await withTwoFactor('dot');
		for (let round = 0; round < 2; round++) {
			const { headers } = await enterPassword('dot');
			for (let i = 0; i < 5; i++)
				expect(await enterCode(headers, wrong(secret))).toMatchObject({ data: { again: false } });
			if (round === 0)
				expect(await enterCode(headers, totp(secret))).toMatchObject({
					data: { message: 'Too many wrong codes.', again: true }
				});
		}
		expect(await enterCode((await enterPassword('dot')).headers, totp(secret))).toMatchObject({
			status: 429,
			data: { message: 'Too many wrong codes. Try again in 15 minutes.' }
		});
	});

	it('refuses an account that was disabled between the two steps', async () => {
		const { secret, who } = await withTwoFactor('eli');
		const { headers } = await enterPassword('eli');
		await call(users.actions.ban, { ...boss, form: { userId: who.user.id } });
		expect(await enterCode(headers, later(secret))).toMatchObject({
			status: 400,
			data: { message: 'This account has been disabled.' }
		});
		expect(cookies.get(SESSION)).toBeFalsy();
	});
});

describe('managing it', () => {
	it('replaces the backup codes', async () => {
		const { who, codes } = await withTwoFactor('fay');
		expect(await act('codes', who, { password: 'not it' })).toMatchObject({ status: 400 });
		const next = (await act('codes', who, { password: PASSWORD })) as { codes: string[] };
		expect(next.codes).toHaveLength(10);
		const { headers } = await enterPassword('fay');
		expect(await enterCode(headers, codes[0])).toMatchObject({ status: 400 });
		expect(await enterCode(headers, next.codes[0])).toHaveProperty('redirect');
	});

	it('turns off with the password', async () => {
		const { who } = await withTwoFactor('gus');
		expect(await act('off', who, { password: 'not it' })).toMatchObject({ status: 400 });
		expect(await call(settings.load, who)).toEqual({ on: true });
		expect(await act('off', who, { password: PASSWORD })).toEqual({ off: true });
		expect((await enterPassword('gus')).result).toEqual({ redirect: '/characters' });
		const now = { user: who.user, headers: browser() };
		expect(await act('off', now, { password: PASSWORD })).toMatchObject({ status: 400 });
		expect(await act('codes', now, { password: PASSWORD })).toMatchObject({ status: 400 });
	});

	it('lets an admin turn it off for someone else, but not for themselves', async () => {
		const { who } = await withTwoFactor('hal');
		const off = (userId: string) => call(users.actions.twoFactorOff, { ...boss, form: { userId } });
		expect(await call(users.load, { ...boss, url: '/admin/users?q=hal' })).toMatchObject({
			users: [{ username: 'hal', twoFactor: true }]
		});
		expect(await off(boss.user.id)).toMatchObject({ status: 400 });
		const pending = await enterPassword('hal');
		expect(await off(who.user.id)).toEqual({ ok: true, action: 'admin.user.two-factor.off' });
		expect(await isSignedIn(who.headers)).toBe(false);
		expect(await enterCode(pending.headers, '123456')).toMatchObject({
			data: { message: 'Two-factor login was turned off.', again: true }
		});
		expect((await enterPassword('hal')).result).toEqual({ redirect: '/characters' });
		expect(await auditActions()).toContain('admin.user.two-factor.off');
	});

	it('can be turned off on the server, for an admin nobody else can help', async () => {
		const { who } = await withTwoFactor('ivy');
		const run = (name: string) =>
			promisify(execFile)(process.execPath, ['scripts/two-factor-off.js', name], {
				env: { ...process.env, DATABASE_URL: env.DATABASE_URL }
			});
		await expect(run('nobody')).rejects.toThrow('No account is named nobody');
		await run('Ivy');
		expect(await isSignedIn(who.headers)).toBe(false);
		expect(
			await db.select().from(schema.twoFactor).where(eq(schema.twoFactor.userId, who.user.id))
		).toEqual([]);
		expect((await enterPassword('ivy')).result).toEqual({ redirect: '/characters' });
	});
});

describe('when something else goes wrong', () => {
	const rows = (userId: string) =>
		db.select().from(schema.twoFactor).where(eq(schema.twoFactor.userId, userId));

	it('does not blame the code when the stored secret cannot be read', async () => {
		// What a changed BETTER_AUTH_SECRET looks like: the secret no longer decrypts.
		const spoil = (userId: string) =>
			db
				.update(schema.twoFactor)
				.set({ secret: 'not encrypted' })
				.where(eq(schema.twoFactor.userId, userId));
		const { who, secret } = await withTwoFactor('jon');
		await spoil(who.user.id);
		const { headers } = await enterPassword('jon');
		await expect(enterCode(headers, totp(secret))).rejects.toThrow();
		expect(cookies.get(SESSION)).toBeFalsy();

		const kim = await signedIn('kim');
		await act('start', kim, { password: PASSWORD });
		await spoil(kim.user.id);
		await expect(act('confirm', kim, { code: '123456' })).rejects.toThrow();
		expect(await call(settings.load, kim)).toEqual({ on: false });
	});

	it('does not blame the password when the server fails', async () => {
		const lee = await signedIn('lee');
		const { auth } = await import('#lib/server/auth.ts');
		const enable = vi
			.spyOn(auth.api, 'enableTwoFactor')
			.mockRejectedValueOnce(new Error('no database'));
		await expect(act('start', lee, { password: PASSWORD })).rejects.toThrow('no database');
		enable.mockRestore();
	});

	it('forgets the secret and backup codes of a deleted account', async () => {
		const { who } = await withTwoFactor('max');
		expect(await rows(who.user.id)).toHaveLength(1);
		await call(users.actions.delete, { ...boss, form: { userId: who.user.id } });
		expect(await rows(who.user.id)).toEqual([]);
	});
});
