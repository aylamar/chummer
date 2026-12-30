// SPDX-License-Identifier: GPL-3.0-or-later
// What the character's wishlist costs, and what the ticked things on it would change. Answers with
// a WishPlan and the version it is for. The list itself is changed with edit commands.
import { error, json } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import { EditError, planPurchases } from '#lib/server/edit.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) error(401, 'Sign in first');
	try {
		return json(await planPurchases(db, packStorage, locals.user, params.id));
	} catch (e) {
		if (e instanceof EditError) return json({ message: e.message }, { status: e.status });
		throw e;
	}
};
