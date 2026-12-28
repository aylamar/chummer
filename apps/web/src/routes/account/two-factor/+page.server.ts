// SPDX-License-Identifier: GPL-3.0-or-later
// Turn two-factor login on or off for your own account, and make new backup codes.
import { fail } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import { renderSVG } from 'uqr';
import { auth } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { requireUser, type AppUser } from '#lib/server/guards.ts';
import {
	authenticatorEntry,
	endSessions,
	readCode,
	sessionIds,
	twoFactorOn,
	withPassword
} from '#lib/server/two-factor.ts';
import { logAudit } from '#lib/server/users.ts';
import type { Actions, PageServerLoad } from './$types';

const field = (v: FormDataEntryValue | null) => (typeof v === 'string' ? v : '');

const log = (me: AppUser, action: string) =>
	logAudit(db, { actorId: me.id, action, targetType: 'user', targetId: me.id });

export const load: PageServerLoad = async ({ locals }) => {
	const me = requireUser(locals.user);
	return { on: await twoFactorOn(db, me.id) };
};

const ALREADY_ON = 'Two-factor login is already on.';
const NOT_ON = 'Two-factor login is not on.';

export const actions: Actions = {
	/** Make a secret for the authenticator app. Nothing changes until a code from it is confirmed. */
	start: async ({ request, locals }) => {
		const me = requireUser(locals.user);
		const password = field((await request.formData()).get('password'));
		if (await twoFactorOn(db, me.id)) return fail(400, { message: ALREADY_ON });
		let totpURI = '';
		const refused = await withPassword(me.id, async () => {
			const res = await auth.api.enableTwoFactor({
				body: { password, method: 'totp' },
				headers: request.headers
			});
			if (res.method === 'totp') totpURI = res.totpURI;
		});
		if (refused) return fail(refused.status, { message: refused.message });
		const { secret, uri } = authenticatorEntry(
			totpURI,
			me.displayUsername ?? me.username ?? me.name
		);
		return {
			setup: {
				uri,
				secret,
				qr: `data:image/svg+xml,${encodeURIComponent(renderSVG(uri, { border: 2 }))}`
			}
		};
	},

	/** Turn it on with the first code from the app. Shows the backup codes. */
	confirm: async ({ request, locals }) => {
		const me = requireUser(locals.user);
		const { code } = readCode(field((await request.formData()).get('code')));
		// Also keeps an open session from reading the backup codes without the password.
		if (await twoFactorOn(db, me.id)) return fail(400, { message: ALREADY_ON });
		const before = await sessionIds(db, me.id);
		try {
			await auth.api.verifyTOTP({ body: { code }, headers: request.headers });
		} catch (e) {
			if (!(e instanceof APIError)) throw e;
			return fail(400, {
				message: 'That code is not right. Enter the newest one, and check the clock on your phone.'
			});
		}
		// This browser has a new session by now. The older ones never gave a code.
		await endSessions(db, me.id, before);
		await log(me, 'user.two-factor.on');
		const { backupCodes } = await auth.api.viewBackupCodes({ body: { userId: me.id } });
		return { codes: backupCodes, turnedOn: true };
	},

	/** Replace the backup codes. */
	codes: async ({ request, locals }) => {
		const me = requireUser(locals.user);
		const password = field((await request.formData()).get('password'));
		if (!(await twoFactorOn(db, me.id))) return fail(400, { message: NOT_ON });
		let codes: string[] = [];
		const refused = await withPassword(me.id, async () => {
			const res = await auth.api.generateBackupCodes({
				body: { password },
				headers: request.headers
			});
			codes = res.backupCodes;
		});
		if (refused) return fail(refused.status, { message: refused.message });
		await log(me, 'user.two-factor.codes');
		return { codes, turnedOn: false };
	},

	off: async ({ request, locals }) => {
		const me = requireUser(locals.user);
		const password = field((await request.formData()).get('password'));
		if (!(await twoFactorOn(db, me.id))) return fail(400, { message: NOT_ON });
		const refused = await withPassword(me.id, () =>
			auth.api.disableTwoFactor({ body: { password }, headers: request.headers })
		);
		if (refused) return fail(refused.status, { message: refused.message });
		await log(me, 'user.two-factor.off');
		return { off: true };
	}
};
