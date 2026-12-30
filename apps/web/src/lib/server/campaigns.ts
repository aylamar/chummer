// SPDX-License-Identifier: GPL-3.0-or-later
// Campaigns: starting one, joining with a character, and who may do what. A campaign has one GM,
// the user who started it. Players are the owners of the characters in it. Admins may do what the
// GM may.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, asc, count, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { campaignFor, CampaignError, runs } from './campaign-access.ts';
import { plannedSessions, type CampaignSession } from './campaign-sessions.ts';
import { changeRuleset } from './change-ruleset.ts';
import type { Viewer } from './characters.ts';
import { DEFAULT_START, isDate, mediumDate } from '#lib/campaign-dates.ts';
import { TRAINING_MODES, type TrainingMode } from '#lib/rules/training.ts';
import * as schema from './db/schema.ts';
import { getRuleset } from './rules/rulesets.ts';
import type { PackStorage } from './rules/storage.ts';
import { seesHidden } from './spoilers.ts';
import { logAudit, type AppDb } from './users.ts';

const { campaigns, campaignCharacters: members, characters } = schema;

export const MAX_CAMPAIGN_NAME = 100;
export const MAX_CAMPAIGN_DESCRIPTION = 5000;
/** Most campaigns one user may run, so an account cannot fill the database with them. */
export const MAX_CAMPAIGNS = 50;

export { CampaignError };

export type CampaignRow = typeof campaigns.$inferSelect;

export interface CampaignInput {
	name: string;
	description: string;
	visibility: string;
	/** The ruleset to lock the campaign to; empty for none. */
	rulesetId: string;
	/** The in-game day it starts, as YYYY-MM-DD; empty for the default, or to leave it as it is. */
	startDate?: string;
	/** Whether training takes time (TrainingMode); empty for the default, or to leave it as it is. */
	training?: string;
}

const newToken = () => randomBytes(16).toString('base64url');

async function clean(db: AppDb, input: CampaignInput) {
	const name = input.name.trim().replace(/\s+/g, ' ');
	if (!name) throw new CampaignError('Give the campaign a name.');
	if (name.length > MAX_CAMPAIGN_NAME)
		throw new CampaignError(`A name can have ${MAX_CAMPAIGN_NAME} characters at most.`);
	const description = input.description.trim();
	if (description.length > MAX_CAMPAIGN_DESCRIPTION)
		throw new CampaignError(
			`A description can have ${MAX_CAMPAIGN_DESCRIPTION} characters at most.`
		);
	if (input.visibility !== 'public' && input.visibility !== 'private')
		throw new CampaignError('Pick public or private.');
	if (input.rulesetId && !(await getRuleset(db, input.rulesetId)))
		throw new CampaignError('That ruleset no longer exists.');
	if (input.startDate && !isDate(input.startDate))
		throw new CampaignError('Pick the day the campaign starts.');
	if (input.training && !TRAINING_MODES.includes(input.training as TrainingMode))
		throw new CampaignError('Pick how training works.');
	return {
		name,
		description,
		visibility: input.visibility,
		rulesetId: input.rulesetId || null,
		...(input.training ? { training: input.training } : {})
	};
}

const log = (db: AppDb, actor: Viewer, action: string, campaignId: string, details = {}) =>
	logAudit(db, {
		actorId: actor.id,
		action: `campaign.${action}`,
		targetType: 'campaign',
		targetId: campaignId,
		details
	});

/** Start a campaign with the user as its GM. Returns its id. */
export async function createCampaign(db: AppDb, gm: Viewer, input: CampaignInput): Promise<string> {
	const values = await clean(db, input);
	const [{ n }] = await db.select({ n: count() }).from(campaigns).where(eq(campaigns.gmId, gm.id));
	if (n >= MAX_CAMPAIGNS)
		throw new CampaignError(`You can run ${MAX_CAMPAIGNS} campaigns at most.`);
	const id = randomUUID();
	const startDate = input.startDate || DEFAULT_START;
	await db
		.insert(campaigns)
		.values({ id, gmId: gm.id, inviteToken: newToken(), startDate, today: startDate, ...values });
	await log(db, gm, 'create', id, { name: values.name });
	return id;
}

const one = async (db: AppDb, id: string): Promise<CampaignRow | undefined> =>
	(await db.select().from(campaigns).where(eq(campaigns.id, id)))[0];

/** The campaign, if the viewer runs it or is an admin; otherwise as if it did not exist. */
async function managed(db: AppDb, viewer: Viewer, id: string): Promise<CampaignRow> {
	const row = await one(db, id);
	if (!row || !runs(viewer, row)) throw new CampaignError('Campaign not found.', 404);
	return row;
}

/** The dates after changing the start. Until time has passed, today is the start too. */
function movedStart(c: CampaignRow, startDate?: string) {
	if (!startDate || startDate === c.startDate) return {};
	if (c.today === c.startDate) return { startDate, today: startDate };
	if (startDate > c.today)
		throw new CampaignError(
			`The campaign has already reached ${mediumDate(c.today)}. Pick a start on or before that.`
		);
	return { startDate };
}

export async function updateCampaign(db: AppDb, viewer: Viewer, id: string, input: CampaignInput) {
	const before = await managed(db, viewer, id);
	const values = { ...(await clean(db, input)), ...movedStart(before, input.startDate) };
	await db.update(campaigns).set(values).where(eq(campaigns.id, id));
	// Open career editors offer training or not, so they have to notice.
	if (values.training && values.training !== before.training)
		await db
			.update(members)
			.set({ revision: sql`${members.revision} + 1` })
			.where(eq(members.campaignId, id));
	await log(db, viewer, 'update', id, values);
}

/**
 * NPCs that leave a campaign go by their sheet again. Quick ones have none, so they keep their
 * numbers and can be copied into a campaign later.
 */
async function dropTypedNumbers(db: AppDb, campaignId: string, characterId?: string) {
	const npcs = db
		.select({ id: members.characterId })
		.from(members)
		.where(
			and(
				eq(members.campaignId, campaignId),
				eq(members.status, 'npc'),
				characterId ? eq(members.characterId, characterId) : undefined
			)
		);
	await db
		.update(characters)
		.set({ npcStats: null })
		.where(and(inArray(characters.id, npcs), sql`${characters.npcStats}->>'quick' = 'false'`));
}

/** Delete a campaign. Its characters stay with their players, and its NPCs with the GM. */
export async function deleteCampaign(db: AppDb, viewer: Viewer, id: string) {
	const { name } = await managed(db, viewer, id);
	await dropTypedNumbers(db, id);
	await db.delete(campaigns).where(eq(campaigns.id, id));
	await log(db, viewer, 'delete', id, { name });
}

/** Replace the invite link, so the old one stops working. */
export async function resetInvite(db: AppDb, viewer: Viewer, id: string) {
	await managed(db, viewer, id);
	await db.update(campaigns).set({ inviteToken: newToken() }).where(eq(campaigns.id, id));
	await log(db, viewer, 'link', id);
}

// ---------------------------------------------------------------- reading

export interface CampaignSummary {
	id: string;
	name: string;
	description: string;
	visibility: string;
	gmId: string;
	gmName: string | null;
	/** The ruleset the campaign is locked to. */
	ruleset: string | null;
	characters: number;
	/** Requests waiting for the GM. */
	requests: number;
	/** The viewer's own characters in it or waiting to be. */
	mine: { id: string; name: string; pending: boolean }[];
	/** Whether the viewer is its GM or an admin. */
	manages: boolean;
}

/** Campaigns the viewer runs, plays in or may ask to join; every campaign for an admin. */
export async function listCampaigns(db: AppDb, viewer: Viewer): Promise<CampaignSummary[]> {
	const rows = await db
		.select({
			id: campaigns.id,
			name: campaigns.name,
			description: campaigns.description,
			visibility: campaigns.visibility,
			gmId: campaigns.gmId,
			gmName: schema.user.username,
			ruleset: schema.rulesets.name
		})
		.from(campaigns)
		.leftJoin(schema.user, eq(schema.user.id, campaigns.gmId))
		.leftJoin(schema.rulesets, eq(schema.rulesets.id, campaigns.rulesetId))
		.orderBy(asc(campaigns.name), asc(campaigns.createdAt));
	const joined = await db
		.select({
			campaignId: members.campaignId,
			status: members.status,
			id: characters.id,
			name: characters.name,
			ownerId: characters.ownerId
		})
		.from(members)
		.innerJoin(characters, eq(characters.id, members.characterId))
		.where(ne(members.status, 'npc'));
	return rows
		.map((c) => {
			const all = joined.filter((m) => m.campaignId === c.id);
			return {
				...c,
				characters: all.filter((m) => m.status === 'member').length,
				requests: runs(viewer, c) ? all.filter((m) => m.status === 'pending').length : 0,
				mine: all
					.filter((m) => m.ownerId === viewer.id)
					.map((m) => ({ id: m.id, name: m.name, pending: m.status === 'pending' })),
				manages: runs(viewer, c)
			};
		})
		.filter((c) => c.manages || c.mine.length || c.visibility === 'public');
}

export interface CampaignCharacter {
	id: string;
	name: string;
	metatype: string;
	/** Whether it has a portrait to show. */
	portrait: boolean;
	pending: boolean;
	/** Whether it is the viewer's own. */
	mine: boolean;
	/** For the GM: who plays it. */
	player: string | null;
	/** Not on the ruleset the campaign is locked to. Shown to the GM and its player. */
	otherRuleset: boolean;
}

/** An NPC that the GM shows to the players: nothing else about it is theirs to know. */
export interface ShownNpc {
	id: string;
	name: string;
	portrait: boolean;
}

export interface CampaignView {
	id: string;
	name: string;
	description: string;
	visibility: string;
	gmName: string | null;
	/** Whether the viewer is the GM themselves, and whether they may act as one. */
	isGm: boolean;
	manages: boolean;
	/** Whether the viewer has a character in the campaign. */
	plays: boolean;
	/** The ruleset it is locked to. */
	ruleset: { id: string; name: string } | null;
	/** Without NPCs, whoever looks. The GM screen lists those. */
	characters: CampaignCharacter[];
	/** For the GM and players: the NPCs that players may know of. */
	npcs: ShownNpc[];
	/** The in-game day, for the GM and players. */
	today: string | null;
	/** For the GM and players: when they meet next, in the real world. */
	nextSession: CampaignSession | null;
	/** For the GM only. */
	startDate: string | null;
	training: string | null;
	inviteToken: string | null;
}

/**
 * A campaign as the viewer may see it. The GM and admins see everything, players see the other
 * characters' names, metatypes and portraits, and anyone else sees what a public campaign says
 * about itself. `token` is the invite link's, which opens a private campaign as if it were public.
 */
export async function viewCampaign(
	db: AppDb,
	viewer: Viewer,
	id: string,
	token?: string
): Promise<CampaignView | undefined> {
	const row = await one(db, id);
	if (!row) return undefined;
	const everyone = await db
		.select({
			id: characters.id,
			name: characters.name,
			metatype: characters.metatype,
			ownerId: characters.ownerId,
			rulesetId: characters.rulesetId,
			player: schema.user.username,
			status: members.status,
			shown: members.shown,
			portraitId: schema.characterPortraits.id
		})
		.from(members)
		.innerJoin(characters, eq(characters.id, members.characterId))
		.leftJoin(schema.user, eq(schema.user.id, characters.ownerId))
		.leftJoin(
			schema.characterPortraits,
			and(
				eq(schema.characterPortraits.characterId, characters.id),
				eq(schema.characterPortraits.main, true)
			)
		)
		.where(eq(members.campaignId, id))
		.orderBy(asc(characters.name));
	// NPCs leave the list at once, so that nothing below can count or show a hidden one.
	const list = everyone.filter((c) => c.status !== 'npc');
	const manager = runs(viewer, row);
	const own = list.filter((c) => c.ownerId === viewer.id);
	const plays = own.some((c) => c.status === 'member');
	const invited = token !== undefined && token === row.inviteToken;
	if (!manager && !own.length && !invited && row.visibility !== 'public') return undefined;
	const [gm] = await db
		.select({ name: schema.user.username })
		.from(schema.user)
		.where(eq(schema.user.id, row.gmId));
	const ruleset = row.rulesetId ? await getRuleset(db, row.rulesetId) : undefined;
	return {
		id: row.id,
		name: row.name,
		description: row.description,
		visibility: row.visibility,
		gmName: gm?.name ?? null,
		isGm: row.gmId === viewer.id,
		manages: manager,
		plays,
		ruleset: ruleset ? { id: ruleset.id, name: ruleset.name } : null,
		characters: list
			.filter((c) => manager || c.ownerId === viewer.id || (plays && c.status === 'member'))
			.map((c) => {
				const mine = c.ownerId === viewer.id;
				return {
					id: c.id,
					name: c.name,
					metatype: c.metatype,
					portrait: !!c.portraitId && (c.status === 'member' || mine || viewer.role === 'admin'),
					pending: c.status === 'pending',
					mine,
					player: manager ? c.player : null,
					otherRuleset: (manager || mine) && !!ruleset && c.rulesetId !== ruleset.id
				};
			}),
		npcs:
			manager || plays
				? everyone
						.filter((c) => c.status === 'npc' && c.shown)
						.map((c) => ({ id: c.id, name: c.name, portrait: !!c.portraitId }))
				: [],
		today: manager || plays ? row.today : null,
		nextSession: (manager || plays ? (await plannedSessions(db, id))[0] : null) ?? null,
		startDate: manager ? row.startDate : null,
		training: manager ? row.training : null,
		inviteToken: manager ? row.inviteToken : null
	};
}

/**
 * Changes whenever what the campaign's page shows the viewer does, or what their own characters have
 * to confirm. Undefined for those who may not see it.
 */
export async function campaignStamp(
	db: AppDb,
	viewer: Viewer,
	id: string
): Promise<string | undefined> {
	const view = await viewCampaign(db, viewer, id);
	if (!view) return undefined;
	const own = await db
		.select({ id: characters.id, version: characters.version, revision: members.revision })
		.from(members)
		.innerJoin(characters, eq(characters.id, members.characterId))
		.where(
			and(eq(members.campaignId, id), eq(characters.ownerId, viewer.id), ne(members.status, 'npc'))
		)
		.orderBy(asc(characters.id));
	return createHash('sha256')
		.update(JSON.stringify([view, own]))
		.digest('base64url');
}

/** The id of the campaign behind an invite link. */
export async function campaignByToken(db: AppDb, token: string): Promise<string | undefined> {
	if (!token || token.length > 64) return undefined;
	const [row] = await db
		.select({ id: campaigns.id })
		.from(campaigns)
		.where(eq(campaigns.inviteToken, token));
	return row?.id;
}

/** The main portrait of a character in a campaign, for those who may see it there. */
export async function campaignPortrait(
	db: AppDb,
	viewer: Viewer,
	campaignId: string,
	characterId: string
): Promise<{ mime: string; data: Buffer } | undefined> {
	const view = await viewCampaign(db, viewer, campaignId);
	if (!view) return undefined;
	const seen = [...view.characters, ...view.npcs].some((c) => c.id === characterId && c.portrait);
	// The GM screen also shows the NPCs that players do not know of.
	if (!seen) {
		const campaign = await campaignFor(db, viewer, campaignId);
		if (!campaign?.manages || !(await seesHidden(db, viewer, campaign))) return undefined;
		if (!(await isNpcOf(db, campaignId, characterId))) return undefined;
	}
	const [row] = await db
		.select({ mime: schema.characterPortraits.mime, data: schema.characterPortraits.data })
		.from(schema.characterPortraits)
		.where(
			and(
				eq(schema.characterPortraits.characterId, characterId),
				eq(schema.characterPortraits.main, true)
			)
		);
	return row;
}

/** Whether a character is an NPC of this campaign. The caller checks who may know. */
export async function isNpcOf(db: AppDb, campaignId: string, characterId: string) {
	const [row] = await db
		.select({ id: members.characterId })
		.from(members)
		.where(
			and(
				eq(members.characterId, characterId),
				eq(members.campaignId, campaignId),
				eq(members.status, 'npc')
			)
		);
	return !!row;
}

/** The viewer's own characters that are free to join a campaign. Quick NPCs are no such thing. */
export async function charactersToJoin(db: AppDb, viewer: Viewer) {
	const rows = await db
		.select({
			id: characters.id,
			name: characters.name,
			metatype: characters.metatype,
			rulesetId: characters.rulesetId,
			version: characters.version,
			campaignId: members.campaignId
		})
		.from(characters)
		.leftJoin(members, eq(members.characterId, characters.id))
		.where(and(eq(characters.ownerId, viewer.id), isNull(characters.npcStats)))
		.orderBy(asc(characters.name));
	return rows.filter((c) => !c.campaignId);
}

// ---------------------------------------------------------------- joining and leaving

/** Whether the viewer gets in at once; otherwise the GM has to say yes. */
const letIn = (viewer: Viewer, c: CampaignRow, token?: string) =>
	runs(viewer, c) || (token !== undefined && token === c.inviteToken);

export interface JoinOptions {
	characterId: string;
	/** The invite link's token. */
	token?: string;
	/** The locked ruleset the player saw and agreed to switch to. */
	agreedRulesetId?: string;
	/** The character's version when the player saw what switching changes. */
	version?: number;
	quota?: number;
}

/**
 * Join a campaign with one of the viewer's own characters. With the invite link it is in at once;
 * in a public campaign the GM has to let it in. A character that has to change to the campaign's
 * ruleset does so as it gets in, after the player agreed to it.
 */
export async function joinCampaign(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	campaignId: string,
	opts: JoinOptions
): Promise<'member' | 'pending'> {
	const campaign = await one(db, campaignId);
	const view = campaign && (await viewCampaign(db, viewer, campaignId, opts.token));
	if (!campaign || !view) throw new CampaignError('Campaign not found.', 404);
	const [character] = await db
		.select({
			name: characters.name,
			rulesetId: characters.rulesetId,
			npcStats: characters.npcStats
		})
		.from(characters)
		.where(and(eq(characters.id, opts.characterId), eq(characters.ownerId, viewer.id)));
	if (!character) throw new CampaignError('Pick one of your characters.');
	// Its numbers are whatever was typed, which the GM would take for the sheet's.
	if (character.npcStats)
		throw new CampaignError(
			`${character.name} has typed-in stats and no full sheet, so it can only be an NPC.`
		);
	const switchTo =
		campaign.rulesetId && campaign.rulesetId !== character.rulesetId ? campaign.rulesetId : null;
	if (switchTo && opts.agreedRulesetId !== switchTo)
		throw new CampaignError('Check what the campaign’s ruleset changes before you join.', 409);
	const status = letIn(viewer, campaign, opts.token) ? 'member' : 'pending';
	await db.transaction(async (tx) => {
		// Pending first: a member's ruleset is locked, which must not stop the switch itself.
		const added = await tx
			.insert(members)
			.values({
				characterId: opts.characterId,
				campaignId,
				status: 'pending',
				agreedRulesetId: switchTo
			})
			.onConflictDoNothing()
			.returning({ id: members.characterId });
		if (!added.length)
			throw new CampaignError(
				`${character.name} is already in a campaign or waiting to join one. Take it out first.`,
				409
			);
		if (status === 'member')
			await admit(tx, storage, campaign, opts.characterId, opts.version, opts.quota);
		await log(tx, viewer, status === 'member' ? 'join' : 'request', campaignId, {
			character: opts.characterId,
			name: character.name
		});
	});
	return status;
}

/**
 * Turn a request into membership, changing the character's ruleset if the campaign needs it. That
 * change is saved as the player's, since they agreed to it.
 */
async function admit(
	tx: AppDb,
	storage: PackStorage,
	campaign: CampaignRow,
	characterId: string,
	version?: number,
	quota?: number
) {
	const [c] = await tx
		.select({
			ownerId: characters.ownerId,
			rulesetId: characters.rulesetId,
			version: characters.version,
			agreed: members.agreedRulesetId
		})
		.from(members)
		.innerJoin(characters, eq(characters.id, members.characterId))
		.where(
			and(
				eq(members.characterId, characterId),
				eq(members.campaignId, campaign.id),
				// An NPC never asked, and letting it in would show it to the players.
				ne(members.status, 'npc')
			)
		)
		.for('update');
	if (!c) throw new CampaignError('That request is no longer there.', 404);
	if (campaign.rulesetId && campaign.rulesetId !== c.rulesetId) {
		if (c.agreed !== campaign.rulesetId)
			throw new CampaignError(
				'The player has not agreed to the campaign’s ruleset yet. Decline the request and ask them to send it again.',
				409
			);
		await changeRuleset(tx, storage, { id: c.ownerId }, characterId, {
			rulesetId: campaign.rulesetId,
			version: version ?? c.version,
			quota
		});
	}
	await tx.update(members).set({ status: 'member' }).where(eq(members.characterId, characterId));
}

/** The GM lets a waiting character in. */
export async function approveRequest(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	campaignId: string,
	characterId: string,
	quota?: number
) {
	const campaign = await managed(db, viewer, campaignId);
	await db.transaction(async (tx) => {
		await admit(tx, storage, campaign, characterId, undefined, quota);
		await log(tx, viewer, 'approve', campaignId, { character: characterId });
	});
}

/** Take a character out, or withdraw or decline its request: its owner, the GM or an admin may. */
export async function removeFromCampaign(
	db: AppDb,
	viewer: Viewer,
	campaignId: string,
	characterId: string
) {
	const campaign = await one(db, campaignId);
	const [c] = await db
		.select({ ownerId: characters.ownerId, status: members.status })
		.from(members)
		.innerJoin(characters, eq(characters.id, members.characterId))
		.where(and(eq(members.characterId, characterId), eq(members.campaignId, campaignId)));
	if (!campaign || !c || !(runs(viewer, campaign) || c.ownerId === viewer.id))
		throw new CampaignError('That character is not in the campaign.', 404);
	await dropTypedNumbers(db, campaignId, characterId);
	await db
		.delete(members)
		.where(and(eq(members.characterId, characterId), eq(members.campaignId, campaignId)));
	const action = c.ownerId === viewer.id ? 'leave' : c.status === 'pending' ? 'decline' : 'remove';
	await log(db, viewer, action, campaignId, { character: characterId });
}
