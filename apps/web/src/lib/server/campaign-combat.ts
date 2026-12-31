// SPDX-License-Identifier: GPL-3.0-or-later
// The initiative tracker on the GM screen: who is in the fight, their scores and whose go it is.
// Only the GM sees it, and admins who ask to; what players see is in campaign-turns.ts. The rules for
// the order are in lib/rules/initiative.ts.
import { randomInt, randomUUID } from 'node:crypto';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { rollInitiative, sumDice, type D6, type Sheet } from '@chummer/engine';
import { d6 } from '#lib/rules/d6.ts';
import {
	halved,
	inOrder,
	isMode,
	MODES,
	nextStep,
	PASS_COST,
	spent,
	unrolled,
	type CombatUndo,
	type Fighter,
	type Initiative,
	type Mode,
	type Seen,
	type Step
} from '#lib/rules/initiative.ts';
import type { NpcStats } from '#lib/rules/npc-stats.ts';
import { halvesFirst } from '#lib/rules/quality-penalties.ts';
import { managedCampaign } from './campaign-access.ts';
import { CampaignError } from './campaigns.ts';
import { logBroken, type CharacterRow, type Viewer } from './characters.ts';
import * as schema from './db/schema.ts';
import type { PackStorage } from './rules/storage.ts';
import { canProject, edgeOf, sheetFor } from './sheets.ts';
import type { AppDb } from './users.ts';

const { campaignCombats: combats, campaignFighters: fighters } = schema;

export const MAX_FIGHTERS = 100;
export const MAX_FIGHTER_NAME = 100;
/** Scores and initiative the GM may type. */
export const MAX_SCORE = 200;
/** The most dice anyone rolls for initiative. */
export const MAX_DICE = 5;
/** How many steps can be taken back. */
const MAX_UNDO = 20;

type CombatRow = typeof combats.$inferSelect;
export type FighterRow = typeof fighters.$inferSelect;

/** What the tracker needs from a sheet. */
export interface FightNumbers {
	/** Initiative for each place the character can act in, always the physical, with wounds taken off. */
	modes: Partial<Record<Mode, Initiative>>;
	down: boolean;
	edge: number;
	reaction: number;
	intuition: number;
	/** Their first score of a fight is halved. */
	halvesFirst?: boolean;
}

/**
 * `stats` are the numbers typed for an NPC. An astral or Matrix initiative among them means that it
 * can act there, whatever its sheet says.
 */
export function fightNumbers(sheet: Sheet, stats: NpcStats | null): FightNumbers {
	const d = sheet.derived;
	const attribute = (abbrev: string) =>
		sheet.attributes.find((a) => a.abbrev === abbrev)?.totalValue ?? 0;
	const full = (filled: number, boxes: number) => boxes > 0 && filled >= boxes;
	return {
		modes: {
			physical: { value: d.initiativeValue, dice: d.initiativeDice },
			// Perceiving astrally goes at the physical initiative; only projecting has its own.
			...(canProject(sheet) || stats?.numbers.astral !== undefined
				? { astral: { value: d.astralInitiativeValue, dice: d.astralInitiativeDice } }
				: {}),
			// With a commlink, deck, living persona or home node.
			...(sheet.matrix.persona || stats?.numbers.matrix !== undefined
				? {
						ar: { value: d.matrixInitiativeValue, dice: d.matrixInitiativeDice },
						cold: { value: d.matrixInitiativeColdValue, dice: d.matrixInitiativeColdDice },
						hot: { value: d.matrixInitiativeHotValue, dice: d.matrixInitiativeHotDice }
					}
				: {})
		},
		down: full(sheet.condition.physical, d.physicalCM) || full(sheet.condition.stun, d.stunCM),
		edge: edgeOf(sheet),
		reaction: attribute('REA'),
		intuition: attribute('INT'),
		halvesFirst: halvesFirst(sheet.qualities)
	};
}

/** The numbers of a fighter without a character. */
export const plain = (row: FighterRow): FightNumbers => ({
	modes: { physical: { value: row.value, dice: row.dice } },
	down: false,
	edge: 0,
	reaction: 0,
	intuition: 0
});

/** Stand-in numbers for one whose character cannot be worked out: they keep the score they rolled. */
export const standIn = (row: FighterRow) => plain({ ...row, value: row.base });

/** Whether their next score is their first in the fight, and halved. */
const isHalved = (row: FighterRow, n: FightNumbers) =>
	!!n.halvesFirst && row.score === null && row.base === 0;

/** What a fighter rolls now. A place they can no longer act in counts as the physical one. */
const initiativeOf = (n: FightNumbers, mode: Mode): Initiative =>
	n.modes[mode] ?? n.modes.physical!;

/** A fighter as the rules see them: the score follows what changed on the sheet since the roll. */
export const asFighter = (row: FighterRow, n: FightNumbers): Fighter => ({
	id: row.id,
	score: row.score === null ? null : row.score + initiativeOf(n, row.mode).value - row.base,
	acted: row.acted,
	seized: row.seized,
	down: n.down,
	edge: n.edge,
	reaction: n.reaction,
	intuition: n.intuition,
	toss: row.toss
});

// ---------------------------------------------------------------- reading

export interface CombatFighter {
	id: string;
	characterId: string | null;
	name: string;
	score: number | null;
	/** Such as "9 + 1d6". */
	initiative: string;
	mode: Mode;
	/** Where they can act. */
	modes: Mode[];
	acting: boolean;
	acted: boolean;
	seized: boolean;
	down: boolean;
	/** Whether the score they are about to roll is halved. */
	halved: boolean;
	/** Whether players see them in the turn order. Null for the players' characters: always. */
	shown: boolean | null;
}

export interface CombatView {
	turn: number;
	/** 0 while initiative is being rolled. */
	pass: number;
	/** The moment that is shown, so that a second click on Next does nothing. */
	at: string;
	/** What Next does, and whose go it will be. */
	next: { kind: Step['kind']; name: string | null };
	canUndo: boolean;
	/** How many still have to roll. */
	unrolled: number;
	/** In the order they act. */
	fighters: CombatFighter[];
}

const momentOf = (c: CombatRow) => [c.id, c.turn, c.pass, c.acting ?? ''].join('.');

const combatOf = async (db: AppDb, campaignId: string): Promise<CombatRow | undefined> =>
	(await db.select().from(combats).where(eq(combats.campaignId, campaignId)))[0];

/** Changes with the fight; empty when there is none. */
export async function combatStamp(db: AppDb, campaignId: string): Promise<string> {
	const c = await combatOf(db, campaignId);
	return c ? `${c.id}:${c.revision}` : '';
}

/** The fight that is on, for the GM screen. The caller checks access and has the characters. */
export async function combatView(
	db: AppDb,
	campaignId: string,
	characters: { id: string; name: string; fight?: FightNumbers; shown?: boolean }[]
): Promise<CombatView | null> {
	const combat = await combatOf(db, campaignId);
	if (!combat) return null;
	const rows = await db.select().from(fighters).where(eq(fighters.combatId, combat.id));
	const list = rows.flatMap((row) => {
		const c = characters.find((x) => x.id === row.characterId);
		// Joined after the characters were read. The stamp makes the page look again.
		if (row.characterId && !c) return [];
		const n = c ? (c.fight ?? standIn(row)) : plain(row);
		const shown = c ? (c.shown ?? null) : row.shown;
		return [{ row, n, shown, name: c?.name ?? row.name ?? '', ...asFighter(row, n) }];
	});
	const step = nextStep(combat, list);
	return {
		turn: combat.turn,
		pass: combat.pass,
		at: momentOf(combat),
		next: {
			kind: step.kind,
			name: (step.kind !== 'turn' && list.find((f) => f.id === step.acting)?.name) || null
		},
		canUndo: combat.undo.length > 0,
		unrolled: unrolled(list).length,
		fighters: inOrder(list).map(({ row, n, ...f }) => {
			const { value, dice } = initiativeOf(n, row.mode);
			return {
				id: f.id,
				characterId: row.characterId,
				name: f.name,
				score: f.score,
				initiative: `${value} + ${dice}d6`,
				mode: n.modes[row.mode] ? row.mode : 'physical',
				modes: MODES.filter((m) => n.modes[m]),
				acting: f.id === combat.acting,
				acted: f.acted,
				seized: f.seized,
				down: f.down,
				halved: isHalved(row, n),
				shown: f.shown
			};
		})
	};
}

// ---------------------------------------------------------------- changing

/** Change the fight, one change at a time, and let open pages know. */
async function change<T>(
	db: AppDb,
	viewer: Viewer,
	campaignId: string,
	run: (tx: AppDb, combat: CombatRow) => Promise<T>
): Promise<T> {
	await managedCampaign(db, viewer, campaignId);
	return db.transaction(async (tx) => {
		const [combat] = await tx
			.select()
			.from(combats)
			.where(eq(combats.campaignId, campaignId))
			.for('update');
		if (!combat) throw new CampaignError('That combat has ended.', 409);
		const out = await run(tx, combat);
		await tx
			.update(combats)
			.set({ revision: sql`${combats.revision} + 1` })
			.where(eq(combats.id, combat.id));
		return out;
	});
}

const rowsOf = (tx: AppDb, combat: CombatRow) =>
	tx.select().from(fighters).where(eq(fighters.combatId, combat.id));

/** The numbers of a character in a fight. One that cannot be worked out does not stop the others. */
export async function characterNumbers(
	tx: AppDb,
	storage: PackStorage,
	row: FighterRow,
	character: CharacterRow
): Promise<FightNumbers> {
	try {
		return fightNumbers(await sheetFor(tx, storage, character), character.npcStats);
	} catch (e) {
		logBroken(character.id, e);
		return standIn(row);
	}
}

async function numbersOf(tx: AppDb, storage: PackStorage, row: FighterRow): Promise<FightNumbers> {
	if (!row.characterId) return plain(row);
	const [character] = await tx
		.select()
		.from(schema.characters)
		.where(eq(schema.characters.id, row.characterId));
	return characterNumbers(tx, storage, row, character);
}

const update = (tx: AppDb, id: string, values: Partial<FighterRow>) =>
	tx.update(fighters).set(values).where(eq(fighters.id, id));

async function fighterOf(tx: AppDb, combat: CombatRow, id: string): Promise<FighterRow> {
	const row = (await rowsOf(tx, combat)).find((f) => f.id === id);
	if (!row) throw new CampaignError('They are no longer in the fight.', 409);
	return row;
}

const within = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;

export interface FighterInput {
	name: string;
	value: string;
	dice: string;
}

/** Put characters of the campaign, and one more by name if there is one, into the fight. */
async function enter(
	tx: AppDb,
	combat: Pick<CombatRow, 'id' | 'campaignId'>,
	characterIds: string[],
	other?: FighterInput
) {
	const members = schema.campaignCharacters;
	const found = characterIds.length
		? await tx
				.select({ characterId: members.characterId })
				.from(members)
				.where(
					and(
						eq(members.campaignId, combat.campaignId),
						ne(members.status, 'pending'),
						inArray(members.characterId, characterIds)
					)
				)
		: [];
	const add: Partial<FighterRow>[] = found;
	if (other) {
		const name = other.name.trim().replace(/\s+/g, ' ');
		const value = Number(other.value);
		const dice = Number(other.dice);
		if (!name) throw new CampaignError('Give them a name.');
		if (name.length > MAX_FIGHTER_NAME)
			throw new CampaignError(`A name can have ${MAX_FIGHTER_NAME} characters at most.`);
		if (!other.value.trim() || !within(value, 0, MAX_SCORE))
			throw new CampaignError(`Initiative is a whole number from 0 to ${MAX_SCORE}.`);
		if (!within(dice, 1, MAX_DICE))
			throw new CampaignError(`Initiative dice are from 1 to ${MAX_DICE}.`);
		add.push({ name, value, dice });
	}
	if (!add.length) throw new CampaignError('Pick who is in the fight.');
	if ((await tx.$count(fighters, eq(fighters.combatId, combat.id))) + add.length > MAX_FIGHTERS)
		throw new CampaignError(`A fight can have ${MAX_FIGHTERS} fighters at most.`);
	await tx
		.insert(fighters)
		.values(
			add.map((f) => ({ ...f, id: randomUUID(), combatId: combat.id, toss: randomInt(1_000_000) }))
		)
		// Already in the fight.
		.onConflictDoNothing();
}

export async function startCombat(
	db: AppDb,
	viewer: Viewer,
	campaignId: string,
	characterIds: string[],
	other?: FighterInput
) {
	await managedCampaign(db, viewer, campaignId);
	await db.transaction(async (tx) => {
		const [combat] = await tx
			.insert(combats)
			.values({ id: randomUUID(), campaignId })
			.onConflictDoNothing()
			.returning();
		if (!combat) throw new CampaignError('A combat is already running in this campaign.', 409);
		await enter(tx, combat, characterIds, other);
	});
}

export const addFighters = (
	db: AppDb,
	viewer: Viewer,
	campaignId: string,
	characterIds: string[],
	other?: FighterInput
) => change(db, viewer, campaignId, (tx, combat) => enter(tx, combat, characterIds, other));

export const removeFighter = (db: AppDb, viewer: Viewer, campaignId: string, id: string) =>
	change(db, viewer, campaignId, async (tx, combat) => {
		const seen =
			combat.acting === id ? await seenIn(tx, combat, await rowsOf(tx, combat)) : combat.seen;
		await tx.delete(fighters).where(and(eq(fighters.id, id), eq(fighters.combatId, combat.id)));
		if (combat.acting === id)
			await tx.update(combats).set({ acting: null, seen }).where(eq(combats.id, combat.id));
	});

export async function endCombat(db: AppDb, viewer: Viewer, campaignId: string) {
	await managedCampaign(db, viewer, campaignId);
	await db.delete(combats).where(eq(combats.campaignId, campaignId));
}

/** Roll for one fighter, or for everyone who has no score yet. */
export const rollScores = (
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	campaignId: string,
	id?: string,
	die: D6 = d6
) =>
	change(db, viewer, campaignId, async (tx, combat) => {
		for (const row of await rowsOf(tx, combat)) {
			if (row.score !== null || (id && row.id !== id)) continue;
			const n = await numbersOf(tx, storage, row);
			const { value, dice } = initiativeOf(n, row.mode);
			const { total } = rollInitiative(value, dice, die);
			const rolled = isHalved(row, n) ? halved(total) : total;
			await update(tx, row.id, { score: rolled - spent(combat.pass), base: value });
		}
	});

/**
 * Set a score by hand. For someone without one it is what they rolled, which passes that are over
 * are taken off; otherwise it is the score they have now. It is not halved, because the player may
 * have done that already.
 */
export const setScore = (
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	campaignId: string,
	id: string,
	typed: string
) =>
	change(db, viewer, campaignId, async (tx, combat) => {
		const score = Number(typed);
		if (!typed.trim() || !within(score, -MAX_SCORE, MAX_SCORE))
			throw new CampaignError('Type the score as a whole number.');
		const row = await fighterOf(tx, combat, id);
		const { value } = initiativeOf(await numbersOf(tx, storage, row), row.mode);
		await update(tx, id, {
			score: row.score === null ? score - spent(combat.pass) : score,
			base: value
		});
	});

/** Take an interrupt action off a score, or give it back. */
export const adjustScore = (
	db: AppDb,
	viewer: Viewer,
	campaignId: string,
	id: string,
	by: number
) =>
	change(db, viewer, campaignId, async (tx, combat) => {
		if (!within(by, -MAX_SCORE, MAX_SCORE)) throw new CampaignError('Type a whole number.');
		const row = await fighterOf(tx, combat, id);
		if (row.score === null) throw new CampaignError('They have not rolled yet.', 409);
		const score = Math.max(-MAX_SCORE, Math.min(MAX_SCORE, row.score + by));
		await update(tx, id, { score });
	});

/**
 * Switch to another initiative, such as on entering the matrix. The score follows the difference in
 * initiative by itself; dice gained are rolled and added, and dice lost are rolled and taken off.
 * Returns what was rolled, if anything.
 */
export const setMode = (
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	campaignId: string,
	id: string,
	mode: string,
	die: D6 = d6
): Promise<{ dice: number; by: number } | undefined> =>
	change(db, viewer, campaignId, async (tx, combat) => {
		const row = await fighterOf(tx, combat, id);
		const n = await numbersOf(tx, storage, row);
		if (!isMode(mode) || !n.modes[mode])
			throw new CampaignError('They have no initiative of that kind.');
		const more = initiativeOf(n, mode).dice - initiativeOf(n, row.mode).dice;
		if (row.score === null || !more) {
			await update(tx, id, { mode });
			return undefined;
		}
		const dice = Math.abs(more);
		const by = Math.sign(more) * sumDice(dice, die).total;
		await update(tx, id, { mode, score: row.score + by });
		return { dice, by };
	});

/** Seize the initiative, or take that back. It lasts until the turn ends. */
export const setSeized = (
	db: AppDb,
	viewer: Viewer,
	campaignId: string,
	id: string,
	seized: boolean
) =>
	change(db, viewer, campaignId, async (tx, combat) => {
		await fighterOf(tx, combat, id);
		await update(tx, id, { seized });
	});

/** Show a fighter without a character to the players, or hide them. NPCs have showNpc() for that. */
export const showFighter = (
	db: AppDb,
	viewer: Viewer,
	campaignId: string,
	id: string,
	shown: boolean
) =>
	change(db, viewer, campaignId, async (tx, combat) => {
		await fighterOf(tx, combat, id);
		await update(tx, id, { shown });
	});

/**
 * The fighters players know of, with what the turn order needs of their characters: the players'
 * characters, and whoever the GM shows them.
 */
export async function knownFighters(db: AppDb, combatId: string) {
	const { campaignCharacters: members, characters } = schema;
	const rows = await db
		.select({
			row: fighters,
			status: members.status,
			npcShown: members.shown,
			name: characters.name,
			version: characters.version,
			ownerId: characters.ownerId
		})
		.from(fighters)
		.leftJoin(members, eq(members.characterId, fighters.characterId))
		.leftJoin(characters, eq(characters.id, fighters.characterId))
		.where(eq(fighters.combatId, combatId));
	return rows.filter((f) =>
		f.row.characterId ? f.status === 'member' || (f.status === 'npc' && f.npcShown) : f.row.shown
	);
}

/** The latest moment players could see, as the fight leaves the current one. */
async function seenIn(tx: AppDb, combat: CombatRow, rows: FighterRow[]): Promise<Seen | null> {
	const known = await knownFighters(tx, combat.id);
	if (!known.some((f) => f.row.id === combat.acting)) return combat.seen;
	const { turn, pass, acting } = combat;
	return { turn, pass, acting, acted: rows.filter((f) => f.acted).map((f) => f.id) };
}

/** Move the fight to a moment, keeping what is needed to go back. */
const moveTo = async (
	tx: AppDb,
	combat: CombatRow,
	rows: FighterRow[],
	to: { turn: number; pass: number; acting: string | null },
	more: Pick<CombatUndo, 'lowered' | 'scores'> = {}
) => {
	const { turn, pass, acting, seen } = combat;
	const acted = rows.filter((f) => f.acted).map((f) => f.id);
	const undo = [...combat.undo, { turn, pass, acting, acted, seen, ...more }].slice(-MAX_UNDO);
	await tx
		.update(combats)
		.set({ ...to, undo, seen: await seenIn(tx, combat, rows) })
		.where(eq(combats.id, combat.id));
};

/** On to whoever is next, a new pass or a new turn. `at` is the moment that Next was clicked in. */
export const nextFighter = (
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	campaignId: string,
	at: string
) =>
	change(db, viewer, campaignId, async (tx, combat) => {
		// Clicked twice, or someone else was faster.
		if (at !== momentOf(combat)) return;
		const rows = await rowsOf(tx, combat);
		const list: Fighter[] = [];
		for (const row of rows) list.push(asFighter(row, await numbersOf(tx, storage, row)));
		const { kind, ...to } = nextStep(combat, list);
		if (kind === 'rolls') throw new CampaignError('Someone still has to roll initiative.', 409);
		if (kind === 'none') throw new CampaignError('Nobody is left to act.', 409);
		const all = eq(fighters.combatId, combat.id);
		if (kind === 'turn') {
			await moveTo(tx, combat, rows, to, {
				scores: Object.fromEntries(
					rows.map(({ id, score, base, seized }) => [id, { score, base, seized }])
				)
			});
			await tx.update(fighters).set({ score: null, acted: false, seized: false }).where(all);
			return;
		}
		await moveTo(tx, combat, rows, to, kind === 'pass' ? { lowered: true } : {});
		if (kind === 'pass')
			await tx
				.update(fighters)
				.set({ score: sql`${fighters.score} - ${PASS_COST}::int`, acted: false })
				.where(all);
		else if (combat.acting) await update(tx, combat.acting, { acted: true });
	});

/** Let someone act at once, such as after a delayed action. Whoever was acting is done. */
export const actNow = (db: AppDb, viewer: Viewer, campaignId: string, id: string) =>
	change(db, viewer, campaignId, async (tx, combat) => {
		await fighterOf(tx, combat, id);
		if (combat.pass === 0) throw new CampaignError('Start the turn first.', 409);
		if (combat.acting === id) return;
		const { turn, pass } = combat;
		await moveTo(tx, combat, await rowsOf(tx, combat), { turn, pass, acting: id });
		if (combat.acting) await update(tx, combat.acting, { acted: true });
	});

/** Take back the latest step. Changes to scores since then stay, except rolls for a new turn. */
export const undoStep = (db: AppDb, viewer: Viewer, campaignId: string, at: string) =>
	change(db, viewer, campaignId, async (tx, combat) => {
		const last = combat.undo.at(-1);
		if (!last || at !== momentOf(combat)) return;
		const { turn, pass, acting, acted, seen = null, lowered, scores } = last;
		await tx
			.update(combats)
			.set({ turn, pass, acting, seen, undo: combat.undo.slice(0, -1) })
			.where(eq(combats.id, combat.id));
		for (const row of await rowsOf(tx, combat)) {
			const score = lowered && row.score !== null ? row.score + PASS_COST : row.score;
			// Someone who came in during the new turn had no score in the old one.
			const before = scores && (scores[row.id] ?? { score: null, base: 0 });
			await update(tx, row.id, { score, ...before, acted: acted.includes(row.id) });
		}
	});
