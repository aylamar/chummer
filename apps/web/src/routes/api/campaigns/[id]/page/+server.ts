// SPDX-License-Identifier: GPL-3.0-or-later
// { stamp } for the campaign's own page: changes with what it shows the viewer, such as a request to
// join or being let in. The open page asks this every few seconds.
import { error, json } from '@sveltejs/kit';
import { campaignStamp } from '#lib/server/campaigns.ts';
import { db } from '#lib/server/db/index.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) error(401, 'Sign in first');
	const stamp = await campaignStamp(db, locals.user, params.id);
	if (stamp === undefined) error(404, 'Campaign not found');
	return json({ stamp });
};
