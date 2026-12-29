// SPDX-License-Identifier: GPL-3.0-or-later
import { fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import { REGISTRATION } from '$app/env/private';
import { auth } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { signupLimiter, visitorAddress } from '#lib/server/rate-limit.ts';
import {
	claimInvite,
	countAdmins,
	logAudit,
	settleInvite,
	signUpAllowed,
	syntheticEmail,
	validatePassword,
	validateUsername
} from '#lib/server/users.ts';
import type { Actions, PageServerLoad } from './$types';

const field = (v: FormDataEntryValue | null) => (typeof v === 'string' ? v : '');

export const load: PageServerLoad = async ({ locals, url }) => {
	if (locals.user) redirect(303, '/characters');
	if ((await countAdmins(db)) === 0) redirect(303, '/setup');
	const invite = url.searchParams.get('invite') ?? '';
	const allowed = await signUpAllowed(db, REGISTRATION, invite);
	return { allowed: allowed.ok, reason: allowed.ok ? null : allowed.reason, invite };
};

export const actions: Actions = {
	default: async ({ request, getClientAddress }) => {
		const form = await request.formData();
		const username = field(form.get('username')).trim();
		const password = field(form.get('password'));
		const confirm = field(form.get('confirm'));
		const invite = field(form.get('invite'));

		const allowed = await signUpAllowed(db, REGISTRATION, invite);
		if (!allowed.ok) return fail(403, { username, message: allowed.reason });
		const problem =
			validateUsername(username) ??
			validatePassword(password) ??
			(password !== confirm ? 'The passwords do not match.' : null);
		if (problem) return fail(400, { username, message: problem });

		const needsInvite = REGISTRATION === 'invite';
		if (needsInvite && !(await claimInvite(db, invite)))
			return fail(403, { username, message: 'This invite link is invalid, used or expired.' });

		// An invite is a limit of its own.
		const address = REGISTRATION === 'open' ? visitorAddress(getClientAddress) : undefined;
		const wait = address ? signupLimiter.retryAfter(address) : 0;
		if (wait > 0)
			return fail(429, {
				username,
				message: `Too many new accounts from your address. Try again in ${Math.ceil(wait / 60_000)} minutes.`
			});
		// Counted before it is made, so sign-ups sent at once cannot pass the limit together.
		if (address) signupLimiter.fail(address);

		let userId: string;
		try {
			const res = await auth.api.signUpEmail({
				body: {
					email: syntheticEmail(username),
					password,
					name: username,
					username: username.toLowerCase(),
					displayUsername: username
				},
				headers: request.headers
			});
			userId = res.user.id;
		} catch (e) {
			if (address) signupLimiter.forgive(address);
			if (needsInvite) await settleInvite(db, invite, null);
			if (e instanceof APIError) {
				const taken = /already|exists|taken/i.test(e.message);
				// Don't pass Better Auth's internal error text back to the browser.
				return fail(400, {
					username,
					message: taken ? 'That username is taken.' : 'Sign-up failed. Please try again.'
				});
			}
			throw e;
		}
		if (needsInvite) await settleInvite(db, invite, userId);
		await logAudit(db, {
			actorId: userId,
			action: 'user.signup',
			targetType: 'user',
			targetId: userId
		});
		redirect(303, '/characters');
	}
};
