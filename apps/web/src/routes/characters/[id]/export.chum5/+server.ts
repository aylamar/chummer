// SPDX-License-Identifier: GPL-3.0-or-later
// Download a character as a .chum5 file for Chummer5a.
import { error } from '@sveltejs/kit';
import { exportChum5 } from '@chummer/chum5';
import { buildSheet, parseCharacter } from '@chummer/engine';
import { getOwnCharacter } from '#lib/server/characters.ts';
import { db } from '#lib/server/db/index.ts';
import { notesForExport } from '#lib/server/notes.ts';
import { portraitsForExport } from '#lib/server/portraits.ts';
import { requireUser } from '#lib/server/guards.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import { improvementsFor, rulesFor } from '#lib/server/sheets.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, params }) => {
	const me = requireUser(locals.user);
	const row = await getOwnCharacter(db, me, params.id);
	if (!row) error(404, 'Character not found');
	const rules = await rulesFor(db, packStorage, row);
	const doc = parseCharacter(row.doc);
	Object.assign(doc.identity, await notesForExport(db, me, row.id));
	const improvements = await improvementsFor(db, row.id, doc, rules);
	const sheet = buildSheet(doc, { rules, improvements });
	const { mugshots: images, main } = await portraitsForExport(db, row.id);
	const xml = exportChum5(doc, {
		rules,
		improvements,
		karma: sheet.karma,
		nuyen: sheet.nuyen,
		mugshots: { images, main }
	});
	const file = (row.name || 'character').replace(/[^\p{L}\p{N} ._()-]+/gu, '_').slice(0, 100);
	return new Response(xml, {
		headers: {
			'content-type': 'application/xml; charset=utf-8',
			'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file)}.chum5`
		}
	});
};
