// SPDX-License-Identifier: GPL-3.0-or-later
import { error, redirect } from '@sveltejs/kit';
import { characterTime } from '#lib/server/campaign-time.ts';
import { getCharacter } from '#lib/server/characters.ts';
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
		const row = await getCharacter(db, me, params.id);
		const time = row ? await characterTime(db, packStorage, row) : null;
		// Its player confirms what waits; the GM has a page for that.
		return { state, time: time && { ...time, dues: row!.ownerId === me.id ? time.dues : null } };
	} catch (e) {
		if (e instanceof EditError) error(e.status, e.message);
		throw e;
	}
};
