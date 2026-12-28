// SPDX-License-Identifier: GPL-3.0-or-later
// What being in a campaign means for a character: who else may open it, and which ruleset it has to
// use. Kept apart from campaigns.ts, which builds on the character functions that need these.
import { and, eq, exists, inArray, sql } from 'drizzle-orm';
import { karmaSetAside } from '#lib/rules/training.ts';
import type { Viewer } from './characters.ts';
import * as schema from './db/schema.ts';
import type { AppDb } from './users.ts';

const { campaigns, campaignCharacters: members } = schema;

/** What of a campaign's characters its GM may open: not the requests to join. */
const OPEN_TO_GM = ['member', 'npc'];

/** A condition on characters: an NPC in some campaign. */
export const isNpc = (db: AppDb) =>
	exists(
		db
			.select({ one: sql`1` })
			.from(members)
			.where(and(eq(members.characterId, schema.characters.id), eq(members.status, 'npc')))
	);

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
					inArray(members.status, OPEN_TO_GM),
					eq(campaigns.gmId, userId)
				)
			)
	);

/** A campaign and what the viewer is in it. The caller decides whether that is enough. */
export async function campaignFor(db: AppDb, viewer: Viewer, id: string) {
	const [row] = await db
		.select({
			id: campaigns.id,
			name: campaigns.name,
			gmId: campaigns.gmId,
			rulesetId: campaigns.rulesetId,
			startDate: campaigns.startDate,
			today: campaigns.today,
			pay: campaigns.pay,
			training: campaigns.training
		})
		.from(campaigns)
		.where(eq(campaigns.id, id));
	if (!row) return undefined;
	const [own] = await db
		.select({ id: members.characterId })
		.from(members)
		.innerJoin(schema.characters, eq(schema.characters.id, members.characterId))
		.where(
			and(
				eq(members.campaignId, id),
				eq(members.status, 'member'),
				eq(schema.characters.ownerId, viewer.id)
			)
		)
		.limit(1);
	return {
		...row,
		/** Whether the viewer is its GM or an admin. */
		manages: viewer.role === 'admin' || row.gmId === viewer.id,
		/** Whether one of the viewer's characters is in it. */
		plays: !!own
	};
}

/** The campaign a character is in, as a player's character or an NPC. */
export async function campaignOf(db: AppDb, characterId: string) {
	const [row] = await db
		.select({
			id: campaigns.id,
			name: campaigns.name,
			today: campaigns.today,
			npc: sql<boolean>`${members.status} = 'npc'`,
			rulesetId: campaigns.rulesetId,
			ruleset: schema.rulesets.name
		})
		.from(members)
		.innerJoin(campaigns, eq(campaigns.id, members.campaignId))
		.leftJoin(schema.rulesets, eq(schema.rulesets.id, campaigns.rulesetId))
		.where(and(eq(members.characterId, characterId), inArray(members.status, OPEN_TO_GM)));
	return row;
}

/** Karma that a character's training in its campaign has set aside. */
export async function karmaForTraining(db: AppDb, characterId: string): Promise<number> {
	const [row] = await db
		.select({ training: members.training })
		.from(members)
		.where(and(eq(members.characterId, characterId), eq(members.status, 'member')));
	return karmaSetAside(row?.training ?? []);
}

/** The ruleset that a character's campaign is locked to, if any. NPCs may use another. */
export async function rulesetLock(db: AppDb, characterId: string) {
	const c = await campaignOf(db, characterId);
	return c?.rulesetId && c.ruleset && !c.npc
		? { campaign: c.name, rulesetId: c.rulesetId, ruleset: c.ruleset }
		: undefined;
}
