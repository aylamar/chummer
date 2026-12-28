// SPDX-License-Identifier: GPL-3.0-or-later
// { stamp } for the turn order that players see: changes only with what it shows them. Open pages
// ask this every few seconds.
import { error, json } from '@sveltejs/kit';
import { turnStamp } from '#lib/server/campaign-turns.ts';
import { db } from '#lib/server/db/index.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) error(401, 'Sign in first');
	const stamp = await turnStamp(db, locals.user, params.id);
	if (stamp === undefined) error(404, 'Campaign not found');
	return json({ stamp });
};
