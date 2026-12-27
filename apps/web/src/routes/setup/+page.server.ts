// SPDX-License-Identifier: GPL-3.0-or-later
// One-time setup: create the first admin when ADMIN_USERNAME was not provided.
import { fail, redirect } from '@sveltejs/kit';
import { auth } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { countAdmins, createAccount, logAudit, serializeFirstAdmin } from '#lib/server/users.ts';
import type { Actions, PageServerLoad } from './$types';

const field = (v: FormDataEntryValue | null) => (typeof v === 'string' ? v : '');

export const load: PageServerLoad = async () => {
	if ((await countAdmins(db)) > 0) redirect(303, '/login');
	return {};
};

export const actions: Actions = {
	default: async ({ request }) => {
		if ((await countAdmins(db)) > 0) redirect(303, '/login');
		const form = await request.formData();
		const username = field(form.get('username')).trim();
		const password = field(form.get('password'));
		if (password !== field(form.get('confirm')))
			return fail(400, { username, message: 'The passwords do not match.' });
		const outcome = await serializeFirstAdmin(async () => {
			// Re-check inside the gate: a /setup request sent at the same time may have won the race.
			if ((await countAdmins(db)) > 0) return { taken: true as const };
			try {
				const user = await createAccount(auth, { username, password, role: 'admin' });
				await logAudit(db, {
					actorId: user.id,
					action: 'admin.setup',
					targetType: 'user',
					targetId: user.id
				});
				return { ok: true as const };
			} catch (e) {
				return { error: (e as Error).message };
			}
		});
		if ('taken' in outcome) redirect(303, '/login');
		if ('error' in outcome) return fail(400, { username, message: outcome.error });
		await auth.api.signInUsername({ body: { username, password }, headers: request.headers });
		redirect(303, '/admin/users');
	}
};
