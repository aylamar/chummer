// SPDX-License-Identifier: GPL-3.0-or-later
// The turn order as players see it. Nothing here may give away a fighter the GM has not shown: not
// the order, the pass, whose go it is, nor when the page updates. Of an NPC that is shown, players
// get the name, portrait and place in the order. The GM's own view is in campaign-combat.ts.
import { createHash } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { inOrder, nextStep, playersMoment, spent, type Seen } from '#lib/rules/initiative.ts';
import { campaignFor } from './campaign-access.ts';
import { asFighter, fightNumbers, knownFighters, plain } from './campaign-combat.ts';
import type { Viewer } from './characters.ts';
import * as schema from './db/schema.ts';
import type { PackStorage } from './rules/storage.ts';
import { sheetFor } from './sheets.ts';
import type { AppDb } from './users.ts';

const { campaignCombats: combats, characterPortraits: portraits } = schema;

export interface TurnFighter {
	id: string;
	characterId: string | null;
	name: string;
	portrait: boolean;
	/** One of the viewer's own characters. */
	mine: boolean;
	/** One of the players' characters. The next three say nothing for anyone else. */
	player: boolean;
	score: number | null;
	seized: boolean;
	down: boolean;
	acting: boolean;
	acted: boolean;
}

export interface TurnOrder {
	turn: number;
	/** 0 while initiative is being rolled. */
	pass: number;
	/** Who acts after whoever is acting now. Null when that is not known yet or is the same one. */
	next: string | null;
	/** In the order they act. */
	fighters: TurnFighter[];
}

export interface Turns {
	/** Changes whenever what players see does, and only then. */
	stamp: string;
	/** Null when there is no fight, or none that players know of. */
	order: TurnOrder | null;
}

/** The fight without anything that players do not know. */
const playersFight = (db: AppDb, campaignId: string) =>
	// Read at one moment. Half of a new pass would show that someone unseen has started it.
	db.transaction((tx) => readFight(tx, campaignId), {
		isolationLevel: 'repeatable read',
		accessMode: 'read only'
	});

async function readFight(db: AppDb, campaignId: string) {
	const [combat] = await db.select().from(combats).where(eq(combats.campaignId, campaignId));
	if (!combat) return undefined;
	const known = await knownFighters(db, combat.id);
	if (!known.length) return undefined;
	const now: Seen = {
		turn: combat.turn,
		pass: combat.pass,
		acting: combat.acting,
		acted: known.filter((f) => f.row.acted).map((f) => f.row.id)
	};
	const at = playersMoment(now, combat.seen, new Set(known.map((f) => f.row.id)));
	// Passes that players have not seen start must not show in the scores either.
	const unseen = spent(combat.pass) - spent(at.pass);
	const ids = known.flatMap((f) => f.row.characterId ?? []);
	const faces = await db
		.select({ id: portraits.id, characterId: portraits.characterId })
		.from(portraits)
		.where(and(inArray(portraits.characterId, ids), eq(portraits.main, true)));
	return {
		// Not sent to anyone, so the stamp cannot be used to work out an NPC's score.
		secret: combat.id,
		at,
		fighters: known
			.map(({ row, status, name, version, ownerId }) => ({
				row: {
					...row,
					score: row.score === null ? null : row.score + unseen,
					acted: at.acted.includes(row.id)
				},
				name: name ?? row.name ?? '',
				version,
				ownerId,
				player: status === 'member',
				portrait: faces.find((p) => p.characterId === row.characterId)?.id ?? null
			}))
			.sort((a, b) => (a.row.id < b.row.id ? -1 : 1))
	};
}

type PlayersFight = Awaited<ReturnType<typeof playersFight>>;

const stampOf = (fight: PlayersFight) =>
	createHash('sha256')
		.update(JSON.stringify(fight ?? null))
		.digest('base64url');

/** Whether the viewer plays in the campaign or runs it. */
async function follows(db: AppDb, viewer: Viewer, campaignId: string) {
	const c = await campaignFor(db, viewer, campaignId);
	return !!c && (c.plays || c.manages);
}

/** The stamp alone, for open pages. Undefined for those who are not in the campaign. */
export async function turnStamp(db: AppDb, viewer: Viewer, campaignId: string) {
	if (!(await follows(db, viewer, campaignId))) return undefined;
	return stampOf(await playersFight(db, campaignId));
}

/** The turn order as the players see it. Undefined for those who are not in the campaign. */
export async function turnOrder(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	campaignId: string
): Promise<Turns | undefined> {
	if (!(await follows(db, viewer, campaignId))) return undefined;
	const fight = await playersFight(db, campaignId);
	const stamp = stampOf(fight);
	if (!fight) return { stamp, order: null };
	const list = [];
	for (const f of fight.fighters) {
		let numbers = plain(f.row);
		if (f.row.characterId) {
			const [character] = await db
				.select()
				.from(schema.characters)
				.where(eq(schema.characters.id, f.row.characterId));
			// Deleted just now. The stamp makes the page look again.
			if (!character) continue;
			numbers = fightNumbers(await sheetFor(db, storage, character));
		}
		list.push({ ...f, ...asFighter(f.row, numbers) });
	}
	const { turn, pass, acting } = fight.at;
	const step = nextStep(fight.at, list);
	return {
		stamp,
		order: {
			turn,
			pass,
			next:
				(step.kind === 'fighter' || step.kind === 'pass') && step.acting !== acting
					? (list.find((f) => f.id === step.acting)?.name ?? null)
					: null,
			fighters: inOrder(list).map((f) => ({
				id: f.id,
				characterId: f.row.characterId,
				name: f.name,
				portrait: !!f.portrait,
				mine: f.player && f.ownerId === viewer.id,
				player: f.player,
				score: f.player ? f.score : null,
				seized: f.player && f.seized,
				down: f.player && f.down,
				acting: f.id === acting,
				acted: f.acted
			}))
		}
	};
}
