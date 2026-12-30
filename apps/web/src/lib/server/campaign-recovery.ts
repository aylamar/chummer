// SPDX-License-Identifier: GPL-3.0-or-later
// Healing and Insomnia in a campaign: the player or the GM says on the calendar how the tests went,
// and the damage and Edge on the character change with it. The rules are in rules/recovery.ts.
import { and, eq, sql } from 'drizzle-orm';
import { isDate } from '#lib/campaign-dates.ts';
import {
	healPhysical,
	healStun,
	patientOf,
	recoveryAhead,
	sleep,
	startRest,
	type HealingRoll,
	type Patient,
	type RecoveryState
} from '#lib/rules/recovery.ts';
import { CampaignError } from './campaign-access.ts';
import { getCharacter, type Viewer } from './characters.ts';
import * as schema from './db/schema.ts';
import type { PackStorage } from './rules/storage.ts';
import { mostBoxes, setDamage, sheetFor } from './sheets.ts';
import type { AppDb } from './users.ts';

const { campaigns, campaignCharacters: members, characters } = schema;

export interface RecoveryInput {
	characterId: string;
	op: string;
	/** The HealingAhead.stamp that was shown, so that no test is recorded twice. */
	stamp: string;
	hits: string;
	glitch: string;
	/** Boxes that a critical glitch adds. */
	extra: string;
	/** A night, or the day of the next test. */
	date: string;
	/** Bonus dice for the healing tests, and what they are for. */
	dice: string;
	reason: string;
}

/** What an answer changes: what the campaign keeps, and boxes on the character. */
interface Change {
	state: RecoveryState;
	physical?: number;
	stun?: number;
	edge?: number;
}

/** Record what a character does to recover. For whoever may edit it: its player, the GM and admins. */
export async function answerRecovery(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	campaignId: string,
	input: RecoveryInput,
	quota?: number
) {
	await db.transaction(async (tx) => {
		// The character first, as every edit does, so that two changes at once wait and never block.
		await tx
			.select({ id: characters.id })
			.from(characters)
			.where(eq(characters.id, input.characterId))
			.for('update');
		const row = await getCharacter(tx, viewer, input.characterId);
		if (!row) throw new CampaignError('Character not found.', 404);
		const [found] = await tx
			.select({ state: members.recovery, today: campaigns.today })
			.from(members)
			.innerJoin(campaigns, eq(campaigns.id, members.campaignId))
			.where(
				and(
					eq(members.characterId, row.id),
					eq(members.campaignId, campaignId),
					eq(members.status, 'member')
				)
			)
			.for('update', { of: members });
		if (!found || !row.career || !row.rulesetId)
			throw new CampaignError('That character is no longer in the campaign.');
		const sheet = await sheetFor(tx, storage, row);
		const change = next(patientOf(sheet), found.state, input, found.today);
		for (const track of ['physical', 'stun', 'edge'] as const) {
			const value = change[track];
			if (value !== undefined && value !== sheet.condition[track])
				await setDamage(tx, viewer, row.id, track, value, mostBoxes(sheet, track), quota);
		}
		await tx
			.update(members)
			.set({ recovery: change.state, revision: sql`${members.revision} + 1` })
			.where(eq(members.characterId, row.id));
	});
}

function whole(text: string, min: number, max: number, what: string): number {
	const n = Number(text.trim() || NaN);
	if (!Number.isInteger(n) || n < min || n > max)
		throw new CampaignError(`${what} is a whole number from ${min} to ${max}.`);
	return n;
}

function rollOf({ hits, glitch, extra }: RecoveryInput): HealingRoll {
	if (glitch === 'critical')
		return { hits: 0, glitch, extra: whole(extra, 1, 3, 'What a critical glitch adds') };
	if (glitch !== 'none' && glitch !== 'glitch') throw new CampaignError('Pick how the test went.');
	return { hits: whole(hits, 0, 99, 'The number of hits'), glitch, extra: 0 };
}

const CHANGED = 'That has changed since. Look at it again.';

function next(p: Patient, state: RecoveryState, input: RecoveryInput, today: string): Change {
	const healing = recoveryAhead(p, state, today).find((a) => a.kind === 'healing');
	const { rest, nights } = state;
	switch (input.op) {
		case 'rest':
			if (!healing || rest) throw new CampaignError(CHANGED, 409);
			return { state: startRest(state, today) };
		case 'stop':
			return { state: { ...state, rest: null } };
		case 'care': {
			if (!healing) throw new CampaignError(CHANGED, 409);
			const dice = whole(input.dice.trim() || '0', -30, 30, 'The number of bonus dice');
			const reason = input.reason.trim().slice(0, 60);
			return { state: { ...state, care: dice ? { dice, reason } : null } };
		}
		case 'date':
			if (!isDate(input.date)) throw new CampaignError('Pick a date.');
			if (!rest) throw new CampaignError(CHANGED, 409);
			return { state: { ...state, rest: { ...rest, next: input.date } } };
		case 'physical':
		case 'stun': {
			const heal = input.op === 'physical' ? healPhysical : healStun;
			const roll = rollOf(input);
			const change = healing?.stamp === input.stamp && heal(p, state, roll, today);
			if (!change) throw new CampaignError(CHANGED, 409);
			return change;
		}
		case 'slept':
		case 'awake': {
			if (!p.insomnia) throw new CampaignError(CHANGED, 409);
			if (!isDate(input.date) || input.date > today)
				throw new CampaignError('Pick today or an earlier night.');
			const change = sleep(p, state, { date: input.date, slept: input.op === 'slept' });
			if (!change) throw new CampaignError('That night is recorded already.', 409);
			return change;
		}
		case 'forget':
			return { state: { ...state, nights: nights.filter((n) => n.date !== input.date) } };
		default:
			throw new CampaignError('Unknown change.');
	}
}
