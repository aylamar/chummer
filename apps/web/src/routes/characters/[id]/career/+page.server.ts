// SPDX-License-Identifier: GPL-3.0-or-later
import { error, redirect } from '@sveltejs/kit';
import { campaignOf } from '#lib/server/campaign-access.ts';
import { db } from '#lib/server/db/index.ts';
import { EditError, loadForEdit } from '#lib/server/edit.ts';
import { requireUser } from '#lib/server/guards.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const me = requireUser(locals.user);
	try {
		const state = await loadForEdit(db, packStorage, me, params.id);
		if (!state.doc.created) redirect(303, `/characters/${params.id}/build`);
		return { state, campaignDate: (await campaignOf(db, params.id))?.today ?? null };
	} catch (e) {
		if (e instanceof EditError) error(e.status, e.message);
		throw e;
	}
};
