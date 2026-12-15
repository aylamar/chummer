// SPDX-License-Identifier: GPL-3.0-or-later
import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
import { building } from '$app/env';
import { ADMIN_PASSWORD, ADMIN_USERNAME } from '$app/env/private';
import { auth } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { enforce } from '#lib/server/guards.ts';
import { ensureAdmin } from '#lib/server/users.ts';
import { svelteKitHandler } from 'better-auth/svelte-kit';

export const init: ServerInit = async () => {
	if (building) return;
	try {
		const result = await ensureAdmin(auth, db, {
			username: ADMIN_USERNAME,
			password: ADMIN_PASSWORD
		});
		if (result === 'created' || result === 'promoted')
			console.log(`Admin account ${ADMIN_USERNAME} ${result} from ADMIN_USERNAME`);
		else if (result === 'skipped') console.log('No admin yet: open /setup to create one');
	} catch (e) {
		console.error('Could not create the admin account from ADMIN_USERNAME', e);
	}
};

export const handle: Handle = async ({ event, resolve }) => {
	const session = await auth.api.getSession({ headers: event.request.headers });
	if (session) {
		event.locals.session = session.session;
		event.locals.user = session.user;
	}
	enforce(event.url.pathname, event.locals.user);
	return svelteKitHandler({ event, resolve, auth, building });
};

export const handleError: HandleServerError = (input) => {
	// Only unexpected errors reach the logs; 404s and other framework errors are routine.
	if (input.kind === 'unknown')
		console.error(
			`Unhandled error on ${input.event.request.method} ${input.event.url.pathname}`,
			input.error
		);
};
