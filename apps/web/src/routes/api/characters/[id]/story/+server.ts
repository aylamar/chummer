// SPDX-License-Identifier: GPL-3.0-or-later
// A background story written from the character's life modules (Chummer's story builder).
import { randomInt } from 'node:crypto';
import { error, json } from '@sveltejs/kit';
import { buildStory, parseCharacter } from '@chummer/engine';
import { getCharacter } from '#lib/server/characters.ts';
import { db } from '#lib/server/db/index.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import { rulesFor } from '#lib/server/sheets.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) error(401, 'Sign in first');
	const row = await getCharacter(db, locals.user, params.id);
	if (!row) error(404, 'Character not found');
	const rules = await rulesFor(db, packStorage, row);
	const story = buildStory(parseCharacter(row.doc), rules, {
		random: (n) => randomInt(n),
		year: new Date().getUTCFullYear()
	});
	return json({ story });
};
