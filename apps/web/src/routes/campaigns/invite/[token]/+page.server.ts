// SPDX-License-Identifier: GPL-3.0-or-later
// An invite link. It keeps the token in the path, which survives being sent to log in first.
import { error, redirect } from '@sveltejs/kit';
import { campaignByToken } from '#lib/server/campaigns.ts';
import { db } from '#lib/server/db/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	requireUser(locals.user);
	const id = await campaignByToken(db, params.token);
	if (!id) error(404, 'This invite link no longer works. Ask the GM for a new one.');
	redirect(303, `/campaigns/${id}/join?invite=${encodeURIComponent(params.token)}`);
};
