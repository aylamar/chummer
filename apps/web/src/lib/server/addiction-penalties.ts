// SPDX-License-Identifier: GPL-3.0-or-later
// The dice a character loses to its addictions, by what its campaign keeps about them.
import { and, eq } from 'drizzle-orm';
import type { RulesIndex } from '@chummer/data';
import type { Character, TestPenalty } from '@chummer/engine';
import { addictionPenalties } from '#lib/rules/addictions.ts';
import * as schema from './db/schema.ts';
import type { AppDb } from './users.ts';

const { campaignCharacters: members } = schema;

export async function penaltiesFor(
	db: AppDb,
	characterId: string,
	doc: Character,
	rules: RulesIndex
): Promise<TestPenalty[]> {
	const [found] = await db
		.select({ state: members.addictions })
		.from(members)
		.where(and(eq(members.characterId, characterId), eq(members.status, 'member')));
	return addictionPenalties(doc, rules, found?.state ?? null);
}
