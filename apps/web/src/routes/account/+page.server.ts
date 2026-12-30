// SPDX-License-Identifier: GPL-3.0-or-later
// The signed-in user's own account: settings, the password, and whether two-factor login is on.
import { fail } from '@sveltejs/kit';
import { auth } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { isAdmin, requireAdmin, requireUser } from '#lib/server/guards.ts';
import { setSpoilers, wantsSpoilers } from '#lib/server/spoilers.ts';
import { runsCampaign } from '#lib/server/start-page.ts';
import { twoFactorOn, withPassword } from '#lib/server/two-factor.ts';
import { saveSettings } from '#lib/server/user-settings.ts';
import { logAudit, validatePassword } from '#lib/server/users.ts';
import { readChoices } from '#lib/settings.ts';
import type { Actions, PageServerLoad } from './$types';

const field = (v: FormDataEntryValue | null) => (typeof v === 'string' ? v : '');

export const load: PageServerLoad = async ({ locals }) => {
	const me = requireUser(locals.user);
	return {
		twoFactor: await twoFactorOn(db, me.id),
		/** Whether there is a GM screen to start on. */
		runsCampaign: await runsCampaign(db, me.id),
		/** For admins: whether they see what GMs hide from players. */
		spoilers: isAdmin(me) ? await wantsSpoilers(db, me) : null
	};
};

export const actions: Actions = {
	settings: async ({ request, locals }) => {
		const me = requireUser(locals.user);
		const choices = readChoices(await request.formData());
		if (!choices) return fail(400, { problem: 'Choose one from the list.' });
		await saveSettings(db, me.id, choices);
		return { saved: true };
	},
	spoilers: async ({ request, locals }) => {
		const me = requireAdmin(locals.user);
		const spoilers = (await request.formData()).get('show') === 'yes';
		await setSpoilers(db, me, spoilers);
		return { saved: true };
	},
	password: async ({ request, locals }) => {
		const me = requireUser(locals.user);
		const form = await request.formData();
		const newPassword = field(form.get('password'));
		const problem =
			validatePassword(newPassword) ??
			(newPassword !== field(form.get('confirm')) ? 'The passwords do not match.' : null);
		if (problem) return fail(400, { message: problem });

		const refused = await withPassword(me.id, () =>
			auth.api.changePassword({
				body: {
					currentPassword: field(form.get('current')),
					newPassword,
					revokeOtherSessions: true
				},
				headers: request.headers
			})
		);
		if (refused) return fail(refused.status, { message: refused.message });
		await logAudit(db, {
			actorId: me.id,
			action: 'user.password',
			targetType: 'user',
			targetId: me.id
		});
		return { ok: true };
	}
};
