// SPDX-License-Identifier: GPL-3.0-or-later
// The Overwatch Score: the GM keeps it secret from the player, unless the character runs the Baby
// Monitor program (SR5 p. 245). It never goes into the character document, a share link or a log.
import { eq, sql } from 'drizzle-orm';
import { OVERWATCH_MAX, parseCharacter, runsBabyMonitor } from '@chummer/engine';
import { campaignFor, campaignOf } from './campaign-access.ts';
import { getCharacter, ownsCharacter, type CharacterRow, type Viewer } from './characters.ts';
import * as schema from './db/schema.ts';
import { seesHidden } from './spoilers.ts';
import type { AppDb } from './users.ts';

/**
 * The score, or null for a viewer who should not know it. The caller checks that they may open the
 * character. Outside a campaign there is no GM to keep it, so the player does.
 */
export async function overwatchFor(
	db: AppDb,
	viewer: Viewer,
	row: CharacterRow
): Promise<number | null> {
	const of = await campaignOf(db, row.id);
	const campaign = of && (await campaignFor(db, viewer, of.id));
	const sees = campaign ? await seesHidden(db, viewer, campaign) : ownsCharacter(viewer, row);
	return sees || runsBabyMonitor(parseCharacter(row.doc)) ? row.overwatch : null;
}

/**
 * Save a tap on the counter, posted as `value` and `from`, what whoever tapped was looking at: only
 * the difference is applied, so that quick taps and those of two people add up. Returns undefined when
 * the character is not found, and false for a viewer who does not see the score or a form that makes
 * no sense.
 */
export async function saveOverwatch(
	db: AppDb,
	viewer: Viewer,
	id: string,
	form: FormData
): Promise<boolean | undefined> {
	const row = await getCharacter(db, viewer, id);
	if (!row) return undefined;
	if ((await overwatchFor(db, viewer, row)) === null) return false;
	const change = Number(form.get('value')) - Number(form.get('from'));
	if (!Number.isInteger(change) || Math.abs(change) > OVERWATCH_MAX) return false;
	const { characters } = schema;
	await db
		.update(characters)
		.set({
			overwatch: sql`least(${OVERWATCH_MAX}, greatest(0, ${characters.overwatch} + ${change}))`
		})
		.where(eq(characters.id, id));
	return true;
}
