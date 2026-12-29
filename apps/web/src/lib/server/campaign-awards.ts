// SPDX-License-Identifier: GPL-3.0-or-later
// Karma and nuyen the GM gives several characters at once, for example after a run. Each gets log
// entries of their own, the same as when they are added on the sheet.
import { formatNumber } from '#lib/rules/numbers.ts';
import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { expenseDate } from '@chummer/engine';
import { awardCommands, awardText, MAX_REASON, type WaitingAward } from '#lib/rules/awards.ts';
import { managedCampaign } from './campaign-access.ts';
import { recordBooking } from './campaign-catchup.ts';
import { CampaignError } from './campaigns.ts';
import type { Viewer } from './characters.ts';
import * as schema from './db/schema.ts';
import { EditError, editCharacter } from './edit.ts';
import type { PackStorage } from './rules/storage.ts';
import type { AppDb } from './users.ts';

const { campaignCharacters: members, characters } = schema;

/** Most a character can be given at a time. */
const MAX_KARMA = 1000;
const MAX_NUYEN = 100_000_000;

export interface Award {
	characterId: string;
	/** As typed; empty for none. */
	karma: string;
	nuyen: string;
}

function amount(text: string, max: number, whole: boolean): number {
	const n = Number(text.trim());
	if (!Number.isFinite(n) || n < 0 || n > max || (whole && !Number.isInteger(n)))
		throw new CampaignError(
			`Enter ${whole ? 'whole karma' : 'nuyen'} from 0 to ${formatNumber(max)}.`
		);
	return Math.round(n * 100) / 100;
}

/**
 * Give characters in the campaign karma and nuyen, dated the day it is there. Either all of them get
 * theirs or nobody does. Returns how many got something.
 */
export async function giveAwards(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	campaignId: string,
	input: { reason: string; awards: Award[] },
	quota?: number
): Promise<number> {
	const campaign = await managedCampaign(db, viewer, campaignId);
	const reason = input.reason.trim();
	if (!reason) throw new CampaignError('Say what it is for. It shows in each character’s log.');
	if (reason.length > MAX_REASON)
		throw new CampaignError(`Say what it is for in up to ${MAX_REASON} characters.`);
	const given = new Map(
		input.awards
			.map((a) => ({
				id: a.characterId,
				karma: amount(a.karma, MAX_KARMA, true),
				nuyen: amount(a.nuyen, MAX_NUYEN, false)
			}))
			.filter((a) => a.karma || a.nuyen)
			.map((a) => [a.id, a])
	);
	if (!given.size) throw new CampaignError('Enter karma or nuyen for at least one character.');
	await db.transaction(async (tx) => {
		// Locked, so that nobody saves one of them in between.
		const rows = await tx
			.select({ id: characters.id, name: characters.name, version: characters.version })
			.from(characters)
			.innerJoin(members, eq(members.characterId, characters.id))
			.where(
				and(
					inArray(characters.id, [...given.keys()]),
					eq(members.campaignId, campaignId),
					eq(members.status, 'member'),
					eq(characters.career, true)
				)
			)
			.orderBy(asc(characters.id))
			.for('update');
		if (rows.length < given.size)
			throw new CampaignError('One of the characters is no longer in the campaign.', 409);
		for (const { id, name, version } of rows) {
			const award: WaitingAward = {
				...given.get(id)!,
				id: randomUUID(),
				reason,
				date: campaign.today
			};
			try {
				await editCharacter(tx, storage, viewer, id, {
					version,
					commands: awardCommands(award),
					quota,
					now: expenseDate(campaign.today),
					record: { kind: 'award', summary: `Got ${awardText(award)}: ${reason}` },
					also: (inner) => recordBooking(inner, id, version + 1, { awards: [award] })
				});
			} catch (e) {
				if (e instanceof EditError)
					throw new CampaignError(`Nothing was given, because of ${name}: ${e.message}`);
				throw e;
			}
		}
	});
	return given.size;
}
