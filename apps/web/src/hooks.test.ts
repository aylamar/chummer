// SPDX-License-Identifier: GPL-3.0-or-later
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
	call,
	cleanup,
	db,
	env,
	PASSWORD,
	requestEvent,
	signedIn,
	type CallOptions
} from '#lib/server/test-app.ts';
import { saveSettings } from '#lib/server/user-settings.ts';
import { findUserByUsername } from '#lib/server/users.ts';
import { handle, handleError, init } from './hooks.server.ts';
import { load as layout } from './routes/+layout.server.ts';

vi.mock('$app/env', () => ({ building: false, dev: false, browser: false }));
vi.mock('$app/env/private', async () => (await import('#lib/server/test-app.ts')).env);
vi.mock('$app/server', async () => (await import('#lib/server/test-app.ts')).appServer);

let alice: Awaited<ReturnType<typeof signedIn>>;
/** What handle lets through to the page, or the redirect or error instead. */
const visit = (o: CallOptions, page = () => new Response('page')) => {
	const event = requestEvent(o);
	return {
		event,
		result: call(() => handle({ event, resolve: page } as never))
	};
};

beforeAll(async () => {
	alice = await signedIn('alice');
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
	process.removeAllListeners('sveltekit:shutdown');
	await cleanup();
});

describe('init', () => {
	it('creates the admin from the environment and says so', async () => {
		const log = vi.spyOn(console, 'log').mockImplementation(() => {});
		await init();
		expect(log).toHaveBeenLastCalledWith('No admin yet: open /setup to create one');
		Object.assign(env, { ADMIN_USERNAME: 'root-admin', ADMIN_PASSWORD: PASSWORD });
		await init();
		expect(log).toHaveBeenLastCalledWith('Admin account root-admin created from ADMIN_USERNAME');
		expect((await findUserByUsername(db, 'root-admin'))?.role).toBe('admin');
		await init();
		expect(log).toHaveBeenCalledTimes(2);
	});
});

describe('handle', () => {
	it('knows the user from the session cookie', async () => {
		const { event, result } = visit({ url: '/characters', headers: alice.headers });
		expect(await ((await result) as Response).text()).toBe('page');
		expect(event.locals.user).toMatchObject({ id: alice.user.id, username: 'alice' });
	});

	it('guards private and admin pages before they run', async () => {
		const page = vi.fn(() => new Response());
		expect(await visit({ url: '/characters' }, page).result).toEqual({
			redirect: '/login?next=%2Fcharacters'
		});
		expect(await visit({ url: '/admin/data', headers: alice.headers }, page).result).toEqual({
			error: 403,
			message: 'Admins only'
		});
		expect(page).not.toHaveBeenCalled();
	});

	it('refuses changes asked for by another site', async () => {
		const headers = { ...alice.headers, origin: 'https://evil.example' };
		expect(await visit({ url: '/characters', headers, form: {} }).result).toMatchObject({
			error: 403
		});
	});

	it('refuses bodies over the limit of the route', async () => {
		const post = (headers: Record<string, string>) =>
			visit({ url: '/login', headers, form: {} }).result;
		expect(await post({ 'content-length': '10000000' })).toEqual({
			error: 413,
			message: 'That upload is too large.'
		});
		expect(await post({ 'transfer-encoding': 'chunked' })).toMatchObject({ error: 411 });
	});

	it("adds the security headers, keeping the page's own", async () => {
		const page = () => new Response('', { headers: { 'referrer-policy': 'no-referrer' } });
		const res = (await visit({ url: '/' }, page).result) as Response;
		expect(res.headers.get('x-content-type-options')).toBe('nosniff');
		expect(res.headers.get('referrer-policy')).toBe('no-referrer');
	});
});

describe('the layout', () => {
	it('guards client-side navigation and names the user', async () => {
		expect(await call(layout, { url: '/' })).toEqual({ user: null });
		expect(await call(layout, { url: '/rules' })).toEqual({ redirect: '/login?next=%2Frules' });
		expect(await call(layout, { url: '/rules', user: alice.user })).toEqual({
			user: {
				id: alice.user.id,
				username: 'alice',
				role: 'user',
				settings: { theme: null, dice: 'app', weekStart: 'sunday', start: 'characters' }
			}
		});
	});

	it("puts the account's theme on the page before it is shown", async () => {
		await saveSettings(db, alice.user.id, { theme: 'dark' });
		type Transform = { transformPageChunk: (o: { html: string }) => string };
		const page = async (headers = {}) => {
			const event = requestEvent({ url: '/', headers });
			const resolve = async (_: unknown, { transformPageChunk }: Transform) => {
				await layout(event as never);
				return new Response(transformPageChunk({ html: '<html data-theme="%theme%">' }));
			};
			return (await handle({ event, resolve } as never)).text();
		};
		expect(await page(alice.headers)).toBe('<html data-theme="dark">');
		expect(await page()).toBe('<html data-theme="">');
	});
});

describe('handleError', () => {
	it('logs only what was not expected', () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		const event = requestEvent({ url: '/rules' });
		const error = new Error('boom');
		void handleError({ kind: 'not_found', event, error } as never);
		expect(log).not.toHaveBeenCalled();
		void handleError({ kind: 'unknown', event, error } as never);
		expect(log).toHaveBeenCalledWith('Unhandled error on GET /rules', error);
	});
});
