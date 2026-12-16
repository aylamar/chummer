// SPDX-License-Identifier: GPL-3.0-or-later
// Read-only sheet for anyone holding a share link; no login needed.
import { error } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import { getSharedPortrait } from '#lib/server/portraits.ts';
import { getSharedCharacter, sheetFor } from '#lib/server/sheets.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, setHeaders }) => {
	const row = await getSharedCharacter(db, params.token);
	if (!row) error(404, 'This share link does not exist or was revoked.');
	setHeaders({ 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' });
	return {
		character: { name: row.name, buildMethod: row.buildMethod, career: row.career },
		sheet: await sheetFor(db, packStorage, row),
		portrait: !!(await getSharedPortrait(db, params.token))
	};
};
