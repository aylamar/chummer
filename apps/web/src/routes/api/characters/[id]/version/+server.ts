// SPDX-License-Identifier: GPL-3.0-or-later
// { stamp }: changes whenever the character does, or its time in a campaign. Open pages ask this every few seconds.
import { error, json } from '@sveltejs/kit';
import { characterVersion } from '#lib/server/characters.ts';
import { db } from '#lib/server/db/index.ts';
import { overwatchFor } from '#lib/server/overwatch.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals, url }) => {
	if (!locals.user) error(401, 'Sign in first');
	const viewer = locals.user;
	// The sheet also shows the Overwatch Score, which the editors know nothing of.
	const stamp = await characterVersion(
		db,
		viewer,
		params.id,
		url.searchParams.has('sheet') ? (row) => overwatchFor(db, viewer, row) : undefined
	);
	if (stamp === undefined) error(404, 'Character not found');
	return json({ stamp });
};
