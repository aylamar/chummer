// SPDX-License-Identifier: GPL-3.0-or-later
// The signed-in user's own account: change the password.
import { fail } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import { auth } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import { loginLimiter } from '#lib/server/rate-limit.ts';
import { logAudit, validatePassword } from '#lib/server/users.ts';
import type { Actions, PageServerLoad } from './$types';

const field = (v: FormDataEntryValue | null) => (typeof v === 'string' ? v : '');

export const load: PageServerLoad = ({ locals }) => {
	requireUser(locals.user);
};

export const actions: Actions = {
	password: async ({ request, locals }) => {
		const me = requireUser(locals.user);
		const form = await request.formData();
		const newPassword = field(form.get('password'));
		const problem =
			validatePassword(newPassword) ??
			(newPassword !== field(form.get('confirm')) ? 'The passwords do not match.' : null);
		if (problem) return fail(400, { message: problem });

		// Someone at an open session should not get to guess the password without limit.
		const key = `password|${me.id}`;
		const wait = loginLimiter.retryAfter(key);
		if (wait > 0)
			return fail(429, {
				message: `Too many failed attempts. Try again in ${Math.ceil(wait / 60_000)} minutes.`
			});
		loginLimiter.fail(key);
		try {
			await auth.api.changePassword({
				body: {
					currentPassword: field(form.get('current')),
					newPassword,
					revokeOtherSessions: true
				},
				headers: request.headers
			});
		} catch (e) {
			if (e instanceof APIError)
				return fail(400, { message: 'Your current password is not right.' });
			throw e;
		}
		loginLimiter.reset(key);
		await logAudit(db, {
			actorId: me.id,
			action: 'user.password',
			targetType: 'user',
			targetId: me.id
		});
		return { ok: true };
	}
};
