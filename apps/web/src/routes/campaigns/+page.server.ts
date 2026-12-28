// SPDX-License-Identifier: GPL-3.0-or-later
import { listCampaigns } from '#lib/server/campaigns.ts';
import { db } from '#lib/server/db/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const me = requireUser(locals.user);
	const all = await listCampaigns(db, me);
	return {
		running: all.filter((c) => c.gmId === me.id),
		playing: all.filter((c) => c.gmId !== me.id && c.mine.length),
		open: all.filter((c) => c.gmId !== me.id && !c.mine.length && c.visibility === 'public'),
		/** Private campaigns of others, which only admins get. */
		others: all.filter((c) => c.gmId !== me.id && !c.mine.length && c.visibility !== 'public')
	};
};
