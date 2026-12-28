// SPDX-License-Identifier: GPL-3.0-or-later
// { stamp } for the GM screen: changes when a character in the campaign does, or when one joins,
// asks to or leaves. The open screen asks this every few seconds.
import { error, json } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import { gmStamp } from '#lib/server/gm-screen.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) error(401, 'Sign in first');
	const stamp = await gmStamp(db, locals.user, params.id);
	if (stamp === undefined) error(404, 'Campaign not found');
	return json({ stamp });
};
