// SPDX-License-Identifier: GPL-3.0-or-later
// A page of a character's history, newest first: { current, entries, more }. ?before=<version>
// continues after the last entry of a page.
import { error, json } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import { listHistory } from '#lib/server/history.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals, url }) => {
	if (!locals.user) error(401, 'Sign in first');
	const before = url.searchParams.get('before');
	if (before !== null && !/^\d{1,9}$/.test(before)) error(400, 'Bad version');
	const page = await listHistory(
		db,
		locals.user,
		params.id,
		before === null ? undefined : Number(before)
	);
	if (!page) error(404, 'Character not found');
	return json(page);
};
