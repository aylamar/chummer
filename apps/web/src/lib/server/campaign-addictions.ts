// SPDX-License-Identifier: GPL-3.0-or-later
// What a campaign keeps about its characters' addictions: doses count as they are taken on the
// sheet, and the player or the GM answers cravings on the calendar. The rules are in
// rules/addictions.ts.
import { and, eq, sql } from 'drizzle-orm';
import type { RulesIndex } from '@chummer/data';
import { allGear, parseCharacter, type AnyCommand, type Character } from '@chummer/engine';
import { isDate } from '#lib/campaign-dates.ts';
import {
	answerCraving,
	CRAVING_ANSWERS,
	moveCraving,
	takeDrug,
	type AddictionState,
	type CravingAnswer
} from '#lib/rules/addictions.ts';
import { CampaignError } from './campaign-access.ts';
import { getCharacter, type Viewer } from './characters.ts';
import * as schema from './db/schema.ts';
import type { PackStorage } from './rules/storage.ts';
import { rulesFor } from './sheets.ts';
import type { AppDb } from './users.ts';

const { campaigns, campaignCharacters: members } = schema;

/** A character's addictions and the day it is, locked for the transaction. */
async function locked(tx: AppDb, characterId: string) {
	const [found] = await tx
		.select({
			state: members.addictions,
			campaignId: members.campaignId,
			today: campaigns.today
		})
		.from(members)
		.innerJoin(campaigns, eq(campaigns.id, members.campaignId))
		.where(and(eq(members.characterId, characterId), eq(members.status, 'member')))
		.for('update', { of: members });
	return found;
}

/** Doses were taken in the edit that this transaction saves. Outside a campaign they do not count. */
export async function countDoses(
	tx: AppDb,
	characterId: string,
	doc: Character,
	rules: RulesIndex,
	commands: readonly AnyCommand[]
) {
	const names = commands.flatMap((c) =>
		c.type === 'useDose'
			? (doc.drugs.find((d) => d.id === c.id)?.name ?? [])
			: c.type === 'useGear'
				? // Drugs can be gear too. What is not a drug in the rules counts for nothing.
					(allGear(doc).find((g) => g.id === c.id)?.name ?? [])
				: []
	);
	if (!names.length) return;
	const found = await locked(tx, characterId);
	if (!found) return;
	const addictions = names.reduce(
		(state, name) => takeDrug(doc, rules, state, name, found.today),
		found.state
	);
	// The character's version changes too, so whoever watches notices without a new revision.
	await tx.update(members).set({ addictions }).where(eq(members.characterId, characterId));
}

/**
 * Answer a craving, correct its day, or change a drug that is taken. For whoever may edit the
 * character: its player, the GM and admins.
 */
export async function answerAddiction(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	campaignId: string,
	input: { characterId: string; kind: string; id: string; op: string; date: string }
) {
	const row = await getCharacter(db, viewer, input.characterId);
	if (!row) throw new CampaignError('Character not found.', 404);
	const rules = await rulesFor(db, storage, row);
	const doc = parseCharacter(row.doc);
	await db.transaction(async (tx) => {
		const found = await locked(tx, row.id);
		if (found?.campaignId !== campaignId)
			throw new CampaignError('That character is no longer in the campaign.');
		const addictions = next(doc, rules, found.state, input, found.today);
		if (!addictions) throw new CampaignError('That is no longer on the character.', 409);
		await tx
			.update(members)
			.set({ addictions, revision: sql`${members.revision} + 1` })
			.where(eq(members.characterId, row.id));
	});
}

function next(
	doc: Character,
	rules: RulesIndex,
	state: AddictionState,
	{ kind, id, op, date }: { kind: string; id: string; op: string; date: string },
	today: string
): AddictionState | undefined {
	if (kind === 'craving') {
		if (CRAVING_ANSWERS.includes(op as CravingAnswer))
			return answerCraving(doc, rules, state, id, op as CravingAnswer, today);
		if (op === 'date') {
			if (!isDate(date)) throw new CampaignError('Pick a date.');
			return moveCraving(doc, state, id, date, today);
		}
	}
	if (kind === 'drug') {
		if (!state.drugs.some((d) => d.name === id)) return undefined;
		if (op === 'taken') return takeDrug(doc, rules, state, id, today);
		// Whether the test was made or the player drops it, the next dose starts over.
		if (op === 'done') return { ...state, drugs: state.drugs.filter((d) => d.name !== id) };
	}
	throw new CampaignError('Unknown change.');
}
