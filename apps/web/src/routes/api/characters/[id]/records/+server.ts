// SPDX-License-Identifier: GPL-3.0-or-later
// Records of the character's ruleset for the pickers: ?kind=quality&q=ambi&category=Positive
import { error, json } from '@sveltejs/kit';
import { parseCharacter, requirementView } from '@chummer/engine';
import { getCharacter } from '#lib/server/characters.ts';
import { db } from '#lib/server/db/index.ts';
import { listRecords, PICKER_KINDS, type PickerKind } from '#lib/server/records.ts';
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
	const doc = parseCharacter(row.doc);
	const improvements = await improvementsFor(db, row.id, doc, rules);
	return json(
		listRecords(rules, kind, {
			q: url.searchParams.get('q') ?? '',
			category: url.searchParams.get('category') ?? undefined,
			limit: 300,
			doc,
			view: requirementView(doc, rules, { improvements }),
			parentId: url.searchParams.get('parentId') ?? undefined
		})
	);
};
