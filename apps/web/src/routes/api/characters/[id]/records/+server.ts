// SPDX-License-Identifier: GPL-3.0-or-later
// Records of the character's ruleset for the pickers: ?kind=quality&q=ambi&category=Positive.
// Answers with { records, total, categories }.
import { error, json } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';
import { CommandError, parseCharacter, requirementView, withWish } from '@chummer/engine';
import { getCharacter } from '#lib/server/characters.ts';
import { db } from '#lib/server/db/index.ts';
import { listRecordPage, PICKER_KINDS, type PickerKind } from '#lib/server/records.ts';
import { descriptionsOf } from '#lib/server/descriptions.ts';
import { recordKey } from '#lib/rules/descriptions.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import { improvementsFor, rulesFor } from '#lib/server/sheets.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals, url }) => {
	if (!locals.user) error(401, 'Sign in first');
	const row = await getCharacter(db, locals.user, params.id);
	if (!row) error(404, 'Character not found');
	const kind = url.searchParams.get('kind') as PickerKind;
	if (!PICKER_KINDS.includes(kind)) error(400, 'Unknown kind');
	const rules = await rulesFor(db, packStorage, row);
	const parentId = url.searchParams.get('parentId') ?? undefined;
	let doc = parseCharacter(row.doc);
	try {
		// What the item is fitted to may only be on the wishlist so far.
		doc = withWish(doc, parentId, { rules, newId: randomUUID });
	} catch (e) {
		if (e instanceof CommandError) error(400, e.message);
		throw e;
	}
	const improvements = await improvementsFor(db, row.id, doc, rules);
	const page = listRecordPage(rules, kind, {
		q: url.searchParams.get('q') ?? '',
		category: url.searchParams.get('category') ?? undefined,
		limit: 300,
		doc,
		improvements,
		view: requirementView(doc, rules, { improvements }),
		parentId
	});
	const descriptions = await descriptionsOf(
		db,
		page.records.flatMap((r) => (r.file && r.id ? [{ file: r.file, id: r.id }] : []))
	);
	return json({
		...page,
		records: page.records.map((r) => ({
			...r,
			description: descriptions[recordKey({ file: r.file ?? '', id: r.id })]?.text
		}))
	});
};
