// SPDX-License-Identifier: GPL-3.0-or-later
// The second step of a login, for accounts with two-factor login on. The password step left a
// signed cookie, good for ten minutes, that says whose code to check.
import { fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import { auth } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { afterLogin } from '#lib/server/start-page.ts';
import { readCode } from '#lib/server/two-factor.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url, request }) => {
	if (locals.user)
		redirect(303, await afterLogin(db, locals.user.id, url.searchParams.get('next')));
	if (!/better-auth\.two_factor=/.test(request.headers.get('cookie') ?? ''))
		redirect(303, '/login');
};

const START_AGAIN: Record<string, string> = {
	INVALID_TWO_FACTOR_COOKIE: 'This login took too long.',
	TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: 'Too many wrong codes.',
	CODE_USED: 'That code was used before. Wait for the app to show the next one.',
	// Turned off by an admin since the password step.
	TOTP_NOT_ENABLED: 'Two-factor login was turned off.',
	BACKUP_CODES_NOT_ENABLED: 'Two-factor login was turned off.'
};

export const actions: Actions = {
	default: async ({ request, url }) => {
		const input = (await request.formData()).get('code');
		if (typeof input !== 'string' || !input.trim())
			return fail(400, { message: 'Enter a code.', again: false });
		const { kind, code } = readCode(input);
		const call = { body: { code }, headers: request.headers };
		let userId: string;
		try {
			const res = await (kind === 'app'
				? auth.api.verifyTOTP(call)
				: auth.api.verifyBackupCode(call));
			userId = res.user.id;
		} catch (e) {
			if (!(e instanceof APIError)) throw e;
			const reason = String(e.body?.code ?? '');
			if (reason in START_AGAIN) return fail(400, { message: START_AGAIN[reason], again: true });
			if (reason === 'ACCOUNT_TEMPORARILY_LOCKED')
				return fail(429, {
					message: 'Too many wrong codes. Try again in 15 minutes.',
					again: false
				});
			if (reason === 'BANNED_USER')
				return fail(400, { message: 'This account has been disabled.', again: false });
			return fail(400, {
				message:
					kind === 'app'
						? 'That code is not right. Codes change every 30 seconds.'
						: 'That backup code is not right, or was used before.',
				again: false
			});
		}
		redirect(303, await afterLogin(db, userId, url.searchParams.get('next')));
	}
};
