// SPDX-License-Identifier: GPL-3.0-or-later
import { fail } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import { ORIGIN, REGISTRATION } from '$app/env/private';
import { auth } from '#lib/server/auth.ts';
import { searchUsers } from '#lib/server/admin-users.ts';
import { db } from '#lib/server/db/index.ts';
import { requireAdmin } from '#lib/server/guards.ts';
import { removeTwoFactor } from '#lib/server/two-factor.ts';
import {
	createAccount,
	createInvite,
	deleteInvite,
	listInvites,
	logAudit,
	validatePassword
} from '#lib/server/users.ts';
import type { Actions, PageServerLoad } from './$types';

const field = (v: FormDataEntryValue | null) => (typeof v === 'string' ? v : '');

export const load: PageServerLoad = async ({ locals, url }) => {
	requireAdmin(locals.user);
	const q = url.searchParams.get('q') ?? '';
	const invites = REGISTRATION === 'invite' ? await listInvites(db) : [];
	return {
		q,
		registration: REGISTRATION,
		users: await searchUsers(db, q),
		invites: invites
			.filter((i) => !i.usedAt)
			.map((i) => ({
				token: i.token,
				note: i.note,
				url: `${ORIGIN.replace(/\/$/, '')}/signup?invite=${i.token}`,
				expiresAt: i.expiresAt
			})),
		me: locals.user!.id
	};
};

/** Run an admin API call, turning API errors into form failures and logging success. */
async function adminAction(
	locals: App.Locals,
	action: string,
	targetId: string,
	run: () => Promise<unknown>,
	details?: unknown
) {
	const me = requireAdmin(locals.user);
	try {
		await run();
	} catch (e) {
		if (e instanceof APIError || e instanceof Error)
			return fail(400, { message: e.message, action });
		throw e;
	}
	await logAudit(db, { actorId: me.id, action, targetType: 'user', targetId, details });
	return { ok: true, action };
}

export const actions: Actions = {
	create: async ({ request, locals }) => {
		const me = requireAdmin(locals.user);
		const form = await request.formData();
		const username = field(form.get('username')).trim();
		const password = field(form.get('password'));
		const role = field(form.get('role')) === 'admin' ? 'admin' : 'user';
		try {
			const u = await createAccount(auth, { username, password, role, headers: request.headers });
			await logAudit(db, {
				actorId: me.id,
				action: 'admin.user.create',
				targetType: 'user',
				targetId: u.id,
				details: { role }
			});
		} catch (e) {
			return fail(400, { message: (e as Error).message, action: 'admin.user.create', username });
		}
		return { ok: true, action: 'admin.user.create' };
	},
	ban: async ({ request, locals }) => {
		const userId = field((await request.formData()).get('userId'));
		if (userId === locals.user?.id)
			return fail(400, { message: "You can't disable your own account." });
		return adminAction(locals, 'admin.user.ban', userId, () =>
			auth.api.banUser({ body: { userId }, headers: request.headers })
		);
	},
	unban: async ({ request, locals }) => {
		const userId = field((await request.formData()).get('userId'));
		return adminAction(locals, 'admin.user.unban', userId, () =>
			auth.api.unbanUser({ body: { userId }, headers: request.headers })
		);
	},
	delete: async ({ request, locals }) => {
		const userId = field((await request.formData()).get('userId'));
		if (userId === locals.user?.id)
			return fail(400, { message: "You can't delete your own account." });
		return adminAction(locals, 'admin.user.delete', userId, () =>
			auth.api.removeUser({ body: { userId }, headers: request.headers })
		);
	},
	setRole: async ({ request, locals }) => {
		const form = await request.formData();
		const userId = field(form.get('userId'));
		const role = field(form.get('role')) === 'admin' ? 'admin' : 'user';
		if (userId === locals.user?.id && role !== 'admin')
			return fail(400, { message: "You can't remove your own admin role." });
		return adminAction(
			locals,
			'admin.user.role',
			userId,
			() => auth.api.setRole({ body: { userId, role }, headers: request.headers }),
			{ role }
		);
	},
	resetPassword: async ({ request, locals }) => {
		const form = await request.formData();
		const userId = field(form.get('userId'));
		const newPassword = field(form.get('password'));
		const problem = validatePassword(newPassword);
		if (problem) return fail(400, { message: problem, action: 'admin.user.password' });
		return adminAction(locals, 'admin.user.password', userId, async () => {
			await auth.api.setUserPassword({ body: { userId, newPassword }, headers: request.headers });
			await auth.api.revokeUserSessions({ body: { userId }, headers: request.headers });
		});
	},
	twoFactorOff: async ({ request, locals }) => {
		const me = requireAdmin(locals.user);
		const userId = field((await request.formData()).get('userId'));
		// Your own account page asks for your password first; this button must not be a way around it.
		if (userId === me.id)
			return fail(400, { message: 'Turn off your own two-factor login on your account page.' });
		return adminAction(locals, 'admin.user.two-factor.off', userId, () =>
			removeTwoFactor(db, userId)
		);
	},
	invite: async ({ request, locals }) => {
		const me = requireAdmin(locals.user);
		const note = field((await request.formData()).get('note')).trim();
		const invite = await createInvite(db, {
			createdBy: me.id,
			note: note || undefined,
			expiresInDays: 14
		});
		await logAudit(db, {
			actorId: me.id,
			action: 'admin.invite.create',
			targetType: 'invite',
			targetId: invite.token
		});
		return { ok: true, action: 'admin.invite.create' };
	},
	revokeInvite: async ({ request, locals }) => {
		const me = requireAdmin(locals.user);
		const token = field((await request.formData()).get('token'));
		await deleteInvite(db, token);
		await logAudit(db, {
			actorId: me.id,
			action: 'admin.invite.revoke',
			targetType: 'invite',
			targetId: token
		});
		return { ok: true, action: 'admin.invite.revoke' };
	}
};
