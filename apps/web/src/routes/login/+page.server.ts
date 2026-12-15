// SPDX-License-Identifier: GPL-3.0-or-later
import { fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import { auth } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { safeNext } from '#lib/server/guards.ts';
import { loginLimiter } from '#lib/server/rate-limit.ts';
import { countAdmins } from '#lib/server/users.ts';
import type { Actions, PageServerLoad } from './$types';

const field = (v: FormDataEntryValue | null) => (typeof v === 'string' ? v : '');

export const load: PageServerLoad = async ({ locals, url }) => {
	if (locals.user) redirect(303, safeNext(url.searchParams.get('next')));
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

		const key = `${getClientAddress()}|${username.toLowerCase()}`;
		const wait = loginLimiter.retryAfter(key);
		if (wait > 0)
			return fail(429, {
				username,
				message: `Too many failed attempts. Try again in ${Math.ceil(wait / 60_000)} minutes.`
			});

		try {
			await auth.api.signInUsername({ body: { username, password }, headers: request.headers });
		} catch (e) {
			if (e instanceof APIError) {
				loginLimiter.fail(key);
				const banned = /banned/i.test(e.message);
				return fail(400, {
					username,
					message: banned ? 'This account has been disabled.' : 'Wrong username or password.'
				});
			}
			throw e;
		}
		loginLimiter.reset(key);
		redirect(303, safeNext(url.searchParams.get('next')));
	}
};
