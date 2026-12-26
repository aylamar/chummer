// SPDX-License-Identifier: GPL-3.0-or-later
// Price an item before it is bought. Body: { item, free?, markup? }, as the buy command takes them.
// Answers with a PurchaseQuote, or { message } with 400 or 404. Nothing is saved.
import { error, json } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import { EditError, quotePurchase } from '#lib/server/edit.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, locals, request }) => {
	if (!locals.user) error(401, 'Sign in first');
	const body = (await request.json().catch(() => null)) as { item?: unknown } | null;
	if (!body?.item || typeof body.item !== 'object')
		return json({ message: 'Send an item.' }, { status: 400 });
	try {
		return json(await quotePurchase(db, packStorage, locals.user, params.id, body as never));
	} catch (e) {
		if (e instanceof EditError) return json({ message: e.message }, { status: e.status });
		throw e;
	}
};
