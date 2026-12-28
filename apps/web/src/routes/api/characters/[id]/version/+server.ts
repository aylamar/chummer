// SPDX-License-Identifier: GPL-3.0-or-later
// { stamp }: changes whenever the character does. Open pages ask this every few seconds.
import { error, json } from '@sveltejs/kit';
import { characterVersion } from '#lib/server/characters.ts';
import { db } from '#lib/server/db/index.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) error(401, 'Sign in first');
	const version = await characterVersion(db, locals.user, params.id);
	if (version === undefined) error(404, 'Character not found');
	return json({ stamp: String(version) });
};
