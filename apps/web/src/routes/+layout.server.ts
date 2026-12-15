// SPDX-License-Identifier: GPL-3.0-or-later
import { enforce } from '#lib/server/guards.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals, url }) => {
	// Reading url.pathname makes this load run on every navigation, so client-side navigation
	// to a private page is guarded too (the handle hook only sees full requests).
	enforce(url.pathname, locals.user);
	return {
		user: locals.user
			? {
					id: locals.user.id,
					username: locals.user.displayUsername ?? locals.user.username ?? locals.user.name,
					role: locals.user.role ?? 'user'
				}
			: null
	};
};
