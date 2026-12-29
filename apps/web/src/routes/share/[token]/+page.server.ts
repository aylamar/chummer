// SPDX-License-Identifier: GPL-3.0-or-later
// Read-only sheet for anyone holding a share link; no login needed.
import { error } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import { getSharedPortrait } from '#lib/server/portraits.ts';
import {
	getSharedCharacter,
	redactSharedInfo,
	redactSharedSheet,
	sheetWithInfo
} from '#lib/server/sheets.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, setHeaders }) => {
	const row = await getSharedCharacter(db, params.token);
	if (!row) error(404, 'This share link does not exist or was revoked.');
	setHeaders({ 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' });
	const { sheet, info, descriptions } = await sheetWithInfo(db, packStorage, row);
	// Visitors have no account here, so they do not see who wrote what.
	for (const d of Object.values(descriptions)) delete d.by;
	return {
		character: { name: row.name, buildMethod: row.buildMethod, career: row.career },
		// Read-only visitors must not see the owner's private notes or the player's real name.
		sheet: redactSharedSheet(sheet),
		info: redactSharedInfo(info),
		descriptions,
		portrait: !!(await getSharedPortrait(db, params.token))
	};
};
