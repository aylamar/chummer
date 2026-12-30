// SPDX-License-Identifier: GPL-3.0-or-later
// The browser tells which page is open, for the start pages that go back to it. The server cannot
// tell by itself: links are loaded before they are clicked.
import { error } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import { rememberPage } from '#lib/server/start-page.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) error(401, 'Sign in first');
	const body = (await request.json().catch(() => null)) as { page?: unknown } | null;
	await rememberPage(db, locals.user.id, body?.page);
	return new Response(null, { status: 204 });
};
