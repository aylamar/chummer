// SPDX-License-Identifier: GPL-3.0-or-later
import { fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import { auth } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { addressLimiter, loginLimiter, visitorAddress } from '#lib/server/rate-limit.ts';
import { USERNAME_MAX } from '#lib/server/auth-config.ts';
import { afterLogin } from '#lib/server/start-page.ts';
import { countAdmins } from '#lib/server/users.ts';
import type { Actions, PageServerLoad } from './$types';

const field = (v: FormDataEntryValue | null) => (typeof v === 'string' ? v : '');

export const load: PageServerLoad = async ({ locals, url }) => {
	if (locals.user)
		redirect(303, await afterLogin(db, locals.user.id, url.searchParams.get('next')));
	if ((await countAdmins(db)) === 0) redirect(303, '/setup');
	return {};
};

export const actions: Actions = {
	default: async ({ request, url, getClientAddress }) => {
		const form = await request.formData();
		const username = field(form.get('username')).trim();
		const password = field(form.get('password'));
		if (!username || !password)
			return fail(400, { username, message: 'Enter your username and password.' });

		const address = visitorAddress(getClientAddress);
		const key = `${address}|${username.toLowerCase().slice(0, USERNAME_MAX + 1)}`;
		const wait = Math.max(loginLimiter.retryAfter(key), addressLimiter.retryAfter(address));
		if (wait > 0)
			return fail(429, {
				username,
				message: `Too many failed attempts. Try again in ${Math.ceil(wait / 60_000)} minutes.`
			});

		// Count the attempt before checking it, so attempts sent at once cannot pass the limit together.
		loginLimiter.fail(key);
		addressLimiter.fail(address);
		/** Null when a code is needed first. */
		let userId: string | null;
		try {
			const res = await auth.api.signInUsername({
				body: { username, password },
				headers: request.headers
			});
			// With two-factor login on, there is no session yet: the next page asks for a code.
			userId = res && 'user' in res ? res.user.id : null;
		} catch (e) {
			if (e instanceof APIError) {
				const banned = /banned/i.test(e.message);
				return fail(400, {
					username,
					message: banned ? 'This account has been disabled.' : 'Wrong username or password.'
				});
			}
			throw e;
		}
		loginLimiter.reset(key);
		addressLimiter.forgive(address);
		const next = url.searchParams.get('next');
		if (userId) redirect(303, await afterLogin(db, userId, next));
		redirect(303, `/login/two-factor${next ? `?next=${encodeURIComponent(next)}` : ''}`);
	}
};
