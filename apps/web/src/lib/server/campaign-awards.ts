// SPDX-License-Identifier: GPL-3.0-or-later
// Karma and nuyen the GM gives several characters at once, for example after a run. Each gets log
// entries of their own, the same as when they are added on the sheet.
import { and, asc, eq, inArray } from 'drizzle-orm';
import { expenseDate, type AnyCommand } from '@chummer/engine';
import { campaignFor } from './campaign-access.ts';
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
			`Enter ${whole ? 'whole karma' : 'nuyen'} from 0 to ${max.toLocaleString('en-US')}.`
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
	const campaign = await campaignFor(db, viewer, campaignId);
	if (!campaign?.manages) throw new CampaignError('Campaign not found.', 404);
	const reason = input.reason.trim();
	if (!reason) throw new CampaignError('Say what it is for. It shows in each character’s log.');
	const given = new Map(
		input.awards
			.map((a) => ({
				id: a.characterId,
				Karma: amount(a.karma, MAX_KARMA, true),
				Nuyen: amount(a.nuyen, MAX_NUYEN, false)
			}))
			.filter((a) => a.Karma || a.Nuyen)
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
			const a = given.get(id)!;
			const kinds = (['Karma', 'Nuyen'] as const).filter((kind) => a[kind]);
			const commands: AnyCommand[] = kinds.map((kind) => ({
				type: 'addExpense',
				kind,
				amount: a[kind],
				reason
			}));
			const what = kinds.map((kind) =>
				kind === 'Karma' ? `${a.Karma} karma` : `${a.Nuyen.toLocaleString('en-US')}¥`
			);
			try {
				await editCharacter(tx, storage, viewer, id, {
					version,
					commands,
					quota,
					now: expenseDate(campaign.today),
					record: { kind: 'award', summary: `Got ${what.join(' and ')}: ${reason}` }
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
