// SPDX-License-Identifier: GPL-3.0-or-later
// An admin may also be a player, so what a GM hides from the players is kept from admins too until
// they ask for it on their account page. Until then a hidden NPC is as good as not there for them, also
// by its address. This is about surprises, not access: any admin can ask.
import { and, eq, exists, ne, not, sql } from 'drizzle-orm';
import type { Viewer } from './characters.ts';
import * as schema from './db/schema.ts';
import type { AppDb } from './users.ts';

const { campaigns, campaignCharacters: members, userSettings: settings } = schema;

/** Whether an admin has asked to see what GMs hide. */
export async function wantsSpoilers(db: AppDb, viewer: Viewer): Promise<boolean> {
	if (viewer.role !== 'admin') return false;
	const [row] = await db
		.select({ spoilers: settings.spoilers })
		.from(settings)
		.where(eq(settings.userId, viewer.id));
	return row?.spoilers ?? false;
}

export async function setSpoilers(db: AppDb, viewer: Viewer, spoilers: boolean) {
	await db
		.insert(settings)
		.values({ userId: viewer.id, spoilers })
		.onConflictDoUpdate({ target: settings.userId, set: { spoilers } });
}

/** Whether the viewer sees what is hidden in a campaign: its GM, and admins who asked to. */
export const seesHidden = async (db: AppDb, viewer: Viewer, campaign: { gmId: string }) =>
	campaign.gmId === viewer.id || (await wantsSpoilers(db, viewer));

/** A condition on characters: not an NPC that another GM keeps from the players. */
export const notHiddenFrom = (db: AppDb, viewer: Viewer) =>
	not(
		exists(
			db
				.select({ one: sql`1` })
				.from(members)
				.innerJoin(campaigns, eq(campaigns.id, members.campaignId))
				.where(
					and(
						eq(members.characterId, schema.characters.id),
						eq(members.status, 'npc'),
						eq(members.shown, false),
						ne(campaigns.gmId, viewer.id)
					)
				)
		)
	);
