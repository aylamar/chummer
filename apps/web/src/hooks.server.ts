// SPDX-License-Identifier: GPL-3.0-or-later
import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
import { error } from '@sveltejs/kit';
import { building, dev } from '$app/env';
import { ADMIN_PASSWORD, ADMIN_USERNAME, ORIGIN } from '$app/env/private';
import { auth } from '#lib/server/auth.ts';
import { client, db } from '#lib/server/db/index.ts';
import { crossSite, enforce } from '#lib/server/guards.ts';
import { bodyLimit, refuseBody } from '#lib/server/body-limit.ts';
import { closeNotes } from '#lib/server/note-live.ts';
import { securityHeaders } from '#lib/server/security-headers.ts';
import { ensureAdmin } from '#lib/server/users.ts';

export const init: ServerInit = async () => {
	if (building) return;
	// adapter-node emits this once the last request is done. Open connections would keep the process
	// alive until Docker kills it.
	// Open notes hold connections that end only when they are told to. In development Vite handles the
	// signals, and a listener here would keep it from stopping.
	if (!dev) for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, closeNotes);
	process.once('sveltekit:shutdown', () => void client.end({ timeout: 5 }));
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
	// As SvelteKit's own check, not in development, where the address may differ from ORIGIN.
	if (
		!dev &&
		crossSite(
			event.request.method,
			event.request.headers.get('origin'),
			ORIGIN,
			event.request.headers.get('sec-fetch-site')
		)
	)
		error(403, 'Cross-site requests are not allowed');
	const refused = refuseBody(
		event.request.headers,
		bodyLimit(event.url.pathname, event.locals.user)
	);
	if (refused) error(refused, refused === 413 ? 'That upload is too large.' : 'Length required');
	enforce(event.url.pathname, event.locals.user);
	// Better Auth's own HTTP routes (/api/auth) stay off: its sign-up and login would skip the
	// REGISTRATION rules, invites and login limits. The app calls auth.api on the server instead.
	const response = await resolve(event, {
		// The root layout has loaded by now, so the account's theme is known before the first paint.
		transformPageChunk: ({ html }) => html.replace('%theme%', event.locals.theme ?? '')
	});
	for (const [name, value] of Object.entries(securityHeaders(ORIGIN)))
		if (!response.headers.has(name)) response.headers.set(name, value);
	return response;
};

export const handleError: HandleServerError = (input) => {
	// Only unexpected errors reach the logs; 404s and other framework errors are routine.
	if (input.kind === 'unknown')
		console.error(
			`Unhandled error on ${input.event.request.method} ${input.event.url.pathname}`,
			input.error
		);
};
