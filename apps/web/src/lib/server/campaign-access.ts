// SPDX-License-Identifier: GPL-3.0-or-later
// What being in a campaign means for a character: who else may open it, and which ruleset it has to
// use. Kept apart from campaigns.ts, which builds on the character functions that need these.
import { and, eq, exists } from 'drizzle-orm';
import * as schema from './db/schema.ts';
import type { AppDb } from './users.ts';

const { campaigns, campaignCharacters: members } = schema;

/** A condition on characters: in a campaign run by this user. Requests to join do not count. */
export const runBy = (db: AppDb, userId: string) =>
	exists(
		db
			.select({ id: campaigns.id })
			.from(members)
			.innerJoin(campaigns, eq(campaigns.id, members.campaignId))
			.where(
				and(
					eq(members.characterId, schema.characters.id),
					eq(members.status, 'member'),
					eq(campaigns.gmId, userId)
				)
			)
	);

/** The campaign a character is in. */
export async function campaignOf(db: AppDb, characterId: string) {
	const [row] = await db
		.select({
			id: campaigns.id,
			name: campaigns.name,
			rulesetId: campaigns.rulesetId,
			ruleset: schema.rulesets.name
		})
		.from(members)
		.innerJoin(campaigns, eq(campaigns.id, members.campaignId))
		.leftJoin(schema.rulesets, eq(schema.rulesets.id, campaigns.rulesetId))
		.where(and(eq(members.characterId, characterId), eq(members.status, 'member')));
	return row;
}

/** The ruleset that a character's campaign is locked to, if any. */
export async function rulesetLock(db: AppDb, characterId: string) {
	const c = await campaignOf(db, characterId);
	return c?.rulesetId && c.ruleset
		? { campaign: c.name, rulesetId: c.rulesetId, ruleset: c.ruleset }
		: undefined;
}
