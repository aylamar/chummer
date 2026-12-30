// SPDX-License-Identifier: GPL-3.0-or-later
// NPCs: the GM's own characters in a campaign. Players do not find out about one unless the GM shows
// it, and then only its name and portrait. Whoever adds an NPC, it belongs to the campaign's GM.
import { and, asc, count, eq, isNull, ne, or, sql } from 'drizzle-orm';
import { noStats, readNpcStats, type NpcStats } from '#lib/rules/npc-stats.ts';
import { managedCampaign } from './campaign-access.ts';
import { CampaignError, isNpcOf, removeFromCampaign } from './campaigns.ts';
import {
	deleteCharacter,
	duplicateCharacter,
	getOwnCharacter,
	importCharacters,
	ImportRefused,
	type ImportFile,
	type Viewer
} from './characters.ts';
import * as schema from './db/schema.ts';
import { createCharacter } from './edit.ts';
import { QuotaError } from './quota.ts';
import type { PackStorage } from './rules/storage.ts';
import { seesHidden } from './spoilers.ts';
import { logAudit, type AppDb } from './users.ts';

const { campaigns, campaignCharacters: members, characters } = schema;

/** Most NPCs in one campaign. The GM screen works out every one of them. */
export const MAX_NPCS = 50;
/** Most copies made at a time. */
export const MAX_COPIES = 10;

/**
 * The campaign, if the viewer runs it. An admin who has not asked for spoilers gets no further: any
 * answer would say something about its NPCs.
 */
async function managedNpcs(db: AppDb, viewer: Viewer, campaignId: string) {
	const campaign = await managedCampaign(db, viewer, campaignId);
	if (!(await seesHidden(db, viewer, campaign)))
		throw new CampaignError('Show campaign spoilers on your account page to change NPCs.');
	return campaign;
}

/** The same for one of its NPCs. */
async function npcOf(db: AppDb, viewer: Viewer, campaignId: string, id: string) {
	await managedNpcs(db, viewer, campaignId);
	if (!(await isNpcOf(db, campaignId, id)))
		throw new CampaignError('That NPC is no longer in the campaign.', 409);
}

/** Refuse more NPCs than fit. In a transaction it also makes others who add some wait. */
async function requireSpace(db: AppDb, campaignId: string, adding: number) {
	await db
		.select({ id: campaigns.id })
		.from(campaigns)
		.where(eq(campaigns.id, campaignId))
		.for('update');
	const [{ n }] = await db
		.select({ n: count() })
		.from(members)
		.where(and(eq(members.campaignId, campaignId), eq(members.status, 'npc')));
	if (n + adding > MAX_NPCS)
		throw new CampaignError(`A campaign can have ${MAX_NPCS} NPCs. Remove some first.`);
}

/** Make characters NPCs of the campaign, hidden from its players. */
async function add(tx: AppDb, viewer: Viewer, campaignId: string, ids: string[]) {
	await tx
		.insert(members)
		.values(ids.map((characterId) => ({ characterId, campaignId, status: 'npc' })));
	for (const character of ids) await log(tx, viewer, 'npc.add', campaignId, { character });
}

const log = (db: AppDb, actor: Viewer, action: string, campaignId: string, details: object) =>
	logAudit(db, {
		actorId: actor.id,
		action: `campaign.${action}`,
		targetType: 'campaign',
		targetId: campaignId,
		details: { ...details }
	});

/** Start a new character as an NPC. Returns its id, for the editor. */
export async function createNpc(
	db: AppDb,
	viewer: Viewer,
	campaignId: string,
	input: { name: string; rulesetId: string; buildMethod: string; quota?: number }
): Promise<string> {
	const { gmId } = await managedNpcs(db, viewer, campaignId);
	const name = input.name.trim();
	if (!name) throw new CampaignError('Give the NPC a name.');
	return db.transaction(async (tx) => {
		await requireSpace(tx, campaignId, 1);
		const id = await createCharacter(tx, { id: gmId }, { ...input, name, npc: true });
		await add(tx, viewer, campaignId, [id]);
		return id;
	});
}

/** Import .chum5 files as NPCs. Returns how many, and what was wrong with the others. */
export async function importNpcs(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	campaignId: string,
	input: { rulesetId: string; files: ImportFile[]; quota?: number }
): Promise<{ added: number; problems: string[] }> {
	const { gmId } = await managedNpcs(db, viewer, campaignId);
	if (!input.files.length) throw new CampaignError('Choose one or more .chum5 files.');
	await requireSpace(db, campaignId, input.files.length);
	let results;
	try {
		results = await importCharacters(db, storage, {
			owner: { id: gmId },
			npcs: true,
			...input
		});
	} catch (e) {
		if (e instanceof ImportRefused) throw new CampaignError(e.message);
		throw e;
	}
	const ids = results.flatMap((r) => (r.ok ? [r.id] : []));
	if (ids.length)
		await db.transaction(async (tx) => {
			await requireSpace(tx, campaignId, ids.length);
			await add(tx, viewer, campaignId, ids);
		});
	return {
		added: ids.length,
		problems: results.flatMap((r) => (r.ok ? [] : [`${r.fileName}: ${r.error}`]))
	};
}

/** Names for copies: "Ganger", "Ganger 2", "Ganger 3" and so on, without those already taken. */
export function npcNames(name: string, taken: string[], n: number): string[] {
	const [, base = name, number = '1'] = /^(.+) (\d{1,6})$/.exec(name) ?? [];
	const used = new Set(taken);
	const names: string[] = [];
	for (let i = Number(number); names.length < n; i++) {
		const next = i === Number(number) ? name : `${base} ${i}`;
		if (!used.has(next)) names.push(next);
	}
	return names;
}

const requireCopies = (n: number) => {
	if (!Number.isInteger(n) || n < 1 || n > MAX_COPIES)
		throw new CampaignError(`Add 1 to ${MAX_COPIES} at a time.`);
};

/** What `n` more NPCs of this name are called. */
async function freeNames(tx: AppDb, campaignId: string, name: string, n: number) {
	const taken = await tx
		.select({ name: characters.name })
		.from(members)
		.innerJoin(characters, eq(characters.id, members.characterId))
		.where(and(eq(members.campaignId, campaignId), eq(members.status, 'npc')));
	return npcNames(
		name,
		taken.map((t) => t.name),
		n
	);
}

function statsFrom(field: (name: string) => string, quick: boolean): NpcStats {
	const read = readNpcStats(field, quick);
	if ('problem' in read) throw new CampaignError(read.problem);
	return read.stats;
}

/** Add one or more NPCs that have no more than the numbers typed for them. Returns their names. */
export async function quickNpcs(
	db: AppDb,
	viewer: Viewer,
	campaignId: string,
	input: {
		name: string;
		copies: number;
		/** The fields of the form, by name. */
		field: (name: string) => string;
		/** What the sheet starts from, should the GM want to fill it in later. */
		rulesetId: string;
		buildMethod: string;
		quota?: number;
	}
): Promise<string[]> {
	const { gmId } = await managedNpcs(db, viewer, campaignId);
	const name = input.name.trim().replace(/\s+/g, ' ').slice(0, 200);
	if (!name) throw new CampaignError('Give the NPC a name.');
	requireCopies(input.copies);
	const npcStats = statsFrom(input.field, true);
	const { rulesetId, buildMethod, quota } = input;
	return db.transaction(async (tx) => {
		await requireSpace(tx, campaignId, input.copies);
		const names = await freeNames(tx, campaignId, name, input.copies);
		const ids: string[] = [];
		for (const called of names) {
			const as = { name: called, rulesetId, buildMethod, quota };
			const id = await createCharacter(tx, { id: gmId }, { ...as, npc: true });
			await tx.update(characters).set({ npcStats }).where(eq(characters.id, id));
			ids.push(id);
		}
		await add(tx, viewer, campaignId, ids);
		return names;
	});
}

/** Change the numbers typed for an NPC. Those left empty come from its sheet, if it has one. */
export async function setNpcNumbers(
	db: AppDb,
	viewer: Viewer,
	campaignId: string,
	characterId: string,
	field: (name: string) => string
) {
	await npcOf(db, viewer, campaignId, characterId);
	const [row] = await db
		.select({ stats: characters.npcStats })
		.from(characters)
		.where(eq(characters.id, characterId));
	const stats = statsFrom(field, !!row?.stats?.quick);
	await db.transaction(async (tx) => {
		await tx
			.update(characters)
			.set({ npcStats: noStats(stats) ? null : stats })
			.where(eq(characters.id, characterId));
		// Open GM screens have to notice.
		await tx
			.update(members)
			.set({ revision: sql`${members.revision} + 1` })
			.where(eq(members.characterId, characterId));
	});
}

/** Copy one of the viewer's own characters, or an NPC, into the campaign as one or more NPCs. */
export async function copyNpc(
	db: AppDb,
	viewer: Viewer,
	campaignId: string,
	input: { characterId: string; copies: number; quota?: number }
): Promise<string[]> {
	const { gmId } = await managedNpcs(db, viewer, campaignId);
	const { copies } = input;
	requireCopies(copies);
	const source = await getOwnCharacter(db, viewer, input.characterId);
	if (!source) throw new CampaignError('Pick one of your characters.');
	try {
		return await db.transaction(async (tx) => {
			await requireSpace(tx, campaignId, copies);
			const names = await freeNames(tx, campaignId, source.name, copies);
			const ids: string[] = [];
			for (const name of names) {
				const as = { ownerId: gmId, name };
				const id = await duplicateCharacter(tx, viewer, source.id, input.quota, as);
				if (!id) throw new CampaignError('That character was deleted.', 409);
				ids.push(id);
			}
			await add(tx, viewer, campaignId, ids);
			return names;
		});
	} catch (e) {
		if (e instanceof QuotaError) throw new CampaignError(e.message);
		throw e;
	}
}

/** Show an NPC's name and portrait to the players, or hide it again. */
export async function showNpc(
	db: AppDb,
	viewer: Viewer,
	campaignId: string,
	characterId: string,
	shown: boolean
) {
	await npcOf(db, viewer, campaignId, characterId);
	await db.update(members).set({ shown }).where(eq(members.characterId, characterId));
	await log(db, viewer, shown ? 'npc.show' : 'npc.hide', campaignId, { character: characterId });
}

/** Take an NPC out: delete it, or keep it among the GM's own characters. */
export async function removeNpc(
	db: AppDb,
	viewer: Viewer,
	campaignId: string,
	characterId: string,
	keep: boolean
) {
	await npcOf(db, viewer, campaignId, characterId);
	if (keep) await removeFromCampaign(db, viewer, campaignId, characterId);
	else await deleteCharacter(db, viewer, characterId);
}

export interface NpcSource {
	id: string;
	name: string;
	metatype: string;
	/** The other campaign it is an NPC in. */
	campaign: string | null;
}

/** What the form for adding NPCs offers. */
export interface NpcOptions {
	sources: NpcSource[];
	rulesets: { id: string; name: string; buildMethod: string }[];
	/** The ruleset picked at first. */
	rulesetId: string;
	buildMethods: string[];
}

/** What the viewer can copy into a campaign: their characters, and NPCs of their other campaigns. */
export async function npcSources(
	db: AppDb,
	viewer: Viewer,
	campaignId: string
): Promise<NpcSource[]> {
	const rows = await db
		.select({
			id: characters.id,
			name: characters.name,
			metatype: characters.metatype,
			status: members.status,
			campaign: campaigns.name
		})
		.from(characters)
		.leftJoin(members, eq(members.characterId, characters.id))
		.leftJoin(campaigns, eq(campaigns.id, members.campaignId))
		.where(
			and(
				eq(characters.ownerId, viewer.id),
				or(isNull(members.status), ne(members.status, 'npc'), ne(members.campaignId, campaignId))
			)
		)
		.orderBy(asc(characters.name), asc(characters.id));
	return rows.map(({ status, campaign, ...c }) => ({
		...c,
		campaign: status === 'npc' ? campaign : null
	}));
}

/** The viewer's campaigns with NPCs, which their list of characters leaves out. */
export async function npcCampaigns(db: AppDb, viewer: Viewer) {
	return db
		.select({ id: campaigns.id, name: campaigns.name, npcs: count() })
		.from(members)
		.innerJoin(campaigns, eq(campaigns.id, members.campaignId))
		.where(and(eq(campaigns.gmId, viewer.id), eq(members.status, 'npc')))
		.groupBy(campaigns.id)
		.orderBy(asc(campaigns.name));
}
