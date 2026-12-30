// SPDX-License-Identifier: GPL-3.0-or-later
import { db } from '#lib/server/db/index.ts';
import { enforce } from '#lib/server/guards.ts';
import { getSettings } from '#lib/server/user-settings.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, url }) => {
	// Reading url.pathname makes this load run on every navigation, so client-side navigation
	// to a private page is guarded too (the handle hook only sees full requests).
	enforce(url.pathname, locals.user);
	const settings = locals.user ? await getSettings(db, locals.user.id) : null;
	locals.theme = settings?.theme;
	return {
		user: locals.user
			? {
					id: locals.user.id,
					username: locals.user.displayUsername ?? locals.user.username ?? locals.user.name,
					role: locals.user.role ?? 'user',
					settings: {
						/** Null until chosen on the account page. */
						theme: settings!.theme,
						dice: settings!.dice,
						weekStart: settings!.weekStart,
						start: settings!.start
					}
				}
			: null
	};
};
