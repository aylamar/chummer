// SPDX-License-Identifier: GPL-3.0-or-later
// { stamp } for the campaign's calendar: changes with its date, what is trained, and the events and
// notes that the viewer may read. The open calendar asks this every few seconds.
import { error, json } from '@sveltejs/kit';
import { calendarStamp } from '#lib/server/campaign-calendar.ts';
import { db } from '#lib/server/db/index.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) error(401, 'Sign in first');
	const stamp = await calendarStamp(db, locals.user, params.id);
	if (stamp === undefined) error(404, 'Campaign not found');
	return json({ stamp });
};
