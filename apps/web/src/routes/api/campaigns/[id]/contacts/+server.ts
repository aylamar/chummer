// SPDX-License-Identifier: GPL-3.0-or-later
// { stamp } for the campaign's contacts: changes with what the viewer sees of them, and with who has
// them on a sheet. The open page asks this every few seconds.
import { error, json } from '@sveltejs/kit';
import { campaignContacts } from '#lib/server/campaign-contacts.ts';
import { db } from '#lib/server/db/index.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) error(401, 'Sign in first');
	const view = await campaignContacts(db, locals.user, params.id);
	if (!view) error(404, 'Campaign not found');
	return json({ stamp: view.stamp });
};
