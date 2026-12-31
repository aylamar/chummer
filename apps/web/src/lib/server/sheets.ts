// SPDX-License-Identifier: GPL-3.0-or-later
// Character sheets: build the sheet for a character, track damage, and read-only share links.
import { randomBytes, randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { BUNDLE_FORMAT, RulesIndex, type RulesBundle } from '@chummer/data';
import {
	buildSheet,
	characterItemInfo,
	collectImprovements,
	parseCharacter,
	type Character,
	type Improvement,
	type ItemInfo,
	type Sheet
} from '@chummer/engine';
import {
	mergeImprovements,
	savedImprovementsOf,
	missingBooks,
	unmatchedItems,
	type UnmatchedItem
} from '@chummer/chum5';
import { getCharacter, getOwnCharacter, type CharacterRow, type Viewer } from './characters.ts';
import { withNpcStats } from '#lib/rules/npc-stats.ts';
import * as schema from './db/schema.ts';
import { penaltiesFor } from './addiction-penalties.ts';
import { descriptionsOf } from './descriptions.ts';
import { saveOverwatch } from './overwatch.ts';
import { recordVersion } from './history.ts';
import { trimHistory } from './quota.ts';
import type { Description } from '#lib/rules/descriptions.ts';
import { compileRulesetById, loadBundle } from './rules/rulesets.ts';
import type { PackStorage } from './rules/storage.ts';
import type { AppDb } from './users.ts';

export { mergeImprovements };

const EMPTY_BUNDLE: RulesBundle = { format: BUNDLE_FORMAT, books: [], enabledBooks: [], files: {} };

/** The character's ruleset, compiled; an empty one when the ruleset was deleted. */
export async function rulesFor(
	db: AppDb,
	storage: PackStorage,
	row: CharacterRow
): Promise<RulesIndex> {
	if (!row.rulesetId) return new RulesIndex(EMPTY_BUNDLE);
	try {
		const compiled = await compileRulesetById(db, storage, row.rulesetId);
		return new RulesIndex((await loadBundle(db, compiled.hash)) ?? EMPTY_BUNDLE);
	} catch {
		return new RulesIndex(EMPTY_BUNDLE);
	}
}

/**
 * Improvements for the sheet. Imported characters use the ones Chummer saved, the record of
 * truth until the engine collects every bonus itself; characters made here collect them. After
 * an imported character is edited, saved improvements of items that are gone are dropped and items
 * added since the import get the engine's improvements.
 */
export async function improvementsFor(
	db: AppDb,
	characterId: string,
	doc: Character,
	rules: RulesIndex
): Promise<Improvement[]> {
	return (await improvementsReader(db, characterId, rules))(doc);
}

/** improvementsFor any version of one character, such as ones that try out a purchase. */
export async function improvementsReader(
	db: AppDb,
	characterId: string,
	rules: RulesIndex
): Promise<(doc: Character) => Improvement[]> {
	const [row] = await db
		.select({
			id: schema.characterImports.id,
			saved: schema.characterImports.savedImprovements,
			report: schema.characterImports.report
		})
		.from(schema.characterImports)
		.where(eq(schema.characterImports.characterId, characterId))
		.orderBy(desc(schema.characterImports.importedAt))
		.limit(1);
	const collected = (doc: Character) => collectImprovements(doc, rules).improvements;
	if (!row) return collected;
	const imported = new Set((row.report as { itemIds?: string[] }).itemIds ?? []);
	let saved = row.saved as Improvement[];
	if (saved.length && !saved.some((i) => i.enabled)) saved = await rereadSaved(db, row.id, saved);
	return (doc) => mergeImprovements(saved, collected(doc), doc, imported);
}

/**
 * Read an import's saved improvements from its file again and store them. Imports made before the
 * importer knew that newer Chummer versions save <enabled> as 1 have all of them turned off.
 */
async function rereadSaved(db: AppDb, importId: string, old: Improvement[]) {
	const { characterImports: t } = schema;
	const [row] = await db.select({ file: t.file }).from(t).where(eq(t.id, importId));
	let saved: Improvement[];
	try {
		saved = savedImprovementsOf(new Uint8Array(row.file));
	} catch {
		return old;
	}
	if (saved.some((i) => i.enabled))
		await db.update(t).set({ savedImprovements: saved }).where(eq(t.id, importId));
	return saved;
}

/**
 * What of a character its ruleset does not have: items with no record, and books. Undefined when
 * the character has no ruleset.
 */
export async function rulesetGaps(
	db: AppDb,
	storage: PackStorage,
	row: CharacterRow
): Promise<{ unmatched: UnmatchedItem[]; missingBooks: string[] } | undefined> {
	if (!row.rulesetId) return undefined;
	const rules = await rulesFor(db, storage, row);
	const doc = parseCharacter(row.doc);
	return { unmatched: unmatchedItems(doc, rules), missingBooks: missingBooks(doc, rules) };
}

/** Build the sheet of a character row. The caller checks access. */
export async function sheetFor(db: AppDb, storage: PackStorage, row: CharacterRow): Promise<Sheet> {
	return (await buildFor(db, storage, row)).sheet;
}

async function buildFor(db: AppDb, storage: PackStorage, row: CharacterRow) {
	const rules = await rulesFor(db, storage, row);
	const doc = parseCharacter(row.doc);
	const improvements = await improvementsFor(db, row.id, doc, rules);
	const testPenalties = await penaltiesFor(db, row.id, doc, rules);
	const sheet = buildSheet(doc, { rules, improvements, testPenalties });
	return { doc, rules, sheet: row.npcStats ? withNpcStats(sheet, row.npcStats) : sheet };
}

/** The sheet of a character row, and what each item on it does. The caller checks access. */
export async function sheetWithInfo(
	db: AppDb,
	storage: PackStorage,
	row: CharacterRow
): Promise<{
	sheet: Sheet;
	info: Record<string, ItemInfo>;
	descriptions: Record<string, Description>;
	/** How many items the ruleset has no record of. */
	unmatched: number;
}> {
	const { doc, rules, sheet } = await buildFor(db, storage, row);
	const info = characterItemInfo(doc, rules, sheet);
	const refs = Object.values(info).flatMap((i) => (i.record ? [i.record] : []));
	return {
		sheet,
		info,
		descriptions: await descriptionsOf(db, refs),
		unmatched: unmatchedItems(doc, rules).length
	};
}

/**
 * A copy of a sheet safe to hand to anyone holding a share link. Share links are read-only but
 * need no account, so the owner's private notes (including the GM-facing game notes), the player's
 * real name, and the notes and links to other characters on everything else are removed. The character's own fiction (concept,
 * description, background) stays, since that is what sharing a sheet is for.
 */
export function redactSharedSheet(sheet: Sheet): Sheet {
	return {
		...withoutPrivate(sheet),
		notes: { ...sheet.notes, notes: '', gameNotes: '' },
		identity: { ...sheet.identity, playerName: '', notes: '', gameNotes: '' }
	};
}

/** `about` is what a GM wrote about a contact of the campaign, for its players. */
const PRIVATE = new Set(['notes', 'gameNotes', 'linkedCharacter', 'campaignContact', 'about']);

/** Every item can have notes, at any depth, and so can kinds that are added later. */
function withoutPrivate<T>(value: T): T {
	if (Array.isArray(value)) return value.map(withoutPrivate) as T;
	if (!value || typeof value !== 'object') return value;
	return Object.fromEntries(
		Object.entries(value)
			.filter(([key]) => !PRIVATE.has(key))
			.map(([key, v]) => [key, withoutPrivate(v)])
	) as T;
}

/**
 * The same for what the items do. For one the ruleset lacks, the text comes from the owner's own
 * file, with their notes in it.
 */
export const redactSharedInfo = (info: Record<string, ItemInfo>): Record<string, ItemInfo> =>
	Object.fromEntries(
		Object.entries(info).map(([id, i]) => [id, i.record ? i : { ...i, texts: [] }])
	);

export type DamageTrack = 'physical' | 'stun' | 'edge';

/**
 * Set the boxes filled on a condition monitor. Whoever may edit the character may; the value is
 * clamped to 0..max. With `from`, the boxes that whoever tapped was looking at, only the difference
 * is applied, so that changes by two people at once add up. Returns the new condition, or undefined
 * when the character is not found.
 */
export async function setDamage(
	db: AppDb,
	viewer: Viewer,
	id: string,
	track: DamageTrack,
	value: number,
	max: number,
	quota?: number,
	from?: number
): Promise<{ physical: number; stun: number; edge: number } | undefined> {
	const saved = await db.transaction(async (tx) => {
		// Taps can overlap: each waits here for the one before it.
		await tx
			.select({ id: schema.characters.id })
			.from(schema.characters)
			.where(eq(schema.characters.id, id))
			.for('update');
		const row = await getCharacter(tx, viewer, id);
		if (!row) return undefined;
		const doc = parseCharacter(row.doc);
		const clamp = (n: number) => Math.max(0, Math.min(Math.trunc(n) || 0, Math.max(0, max)));
		const now = clamp(doc.condition[track]);
		const filled = clamp(from === undefined ? value : now + clamp(value) - clamp(from));
		if (doc.condition[track] === filled) return { row, doc };
		doc.condition = { ...doc.condition, [track]: filled };
		const version = row.version + 1;
		await tx
			.update(schema.characters)
			.set({ doc, version, updatedAt: new Date() })
			.where(eq(schema.characters.id, id));
		await recordVersion(tx, {
			characterId: id,
			version,
			doc,
			rulesetId: row.rulesetId,
			actorId: viewer.id,
			kind: 'damage',
			before: row
		});
		return { row, doc };
	});
	if (!saved) return undefined;
	await trimHistory(db, saved.row.ownerId, quota);
	return saved.doc.condition;
}

/**
 * Save a tap on a damage, Edge or Overwatch Score tracker, posted as `track`, `value` and `from` (see setDamage).
 * Returns undefined when the character is not found, and false for a form that makes no sense.
 */
export async function saveDamage(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	id: string,
	form: FormData,
	quota?: number
): Promise<boolean | undefined> {
	const track = form.get('track');
	if (track === 'overwatch') return saveOverwatch(db, viewer, id, form);
	if (track !== 'physical' && track !== 'stun' && track !== 'edge') return false;
	const row = await getCharacter(db, viewer, id);
	if (!row) return undefined;
	const sheet = await sheetFor(db, storage, row);
	const from = form.get('from');
	const saved = await setDamage(
		db,
		viewer,
		id,
		track,
		Number(form.get('value')),
		mostBoxes(sheet, track),
		quota,
		from === null ? undefined : Number(from)
	);
	return saved && true;
}

export const edgeOf = (sheet: Sheet) =>
	sheet.attributes.find((a) => a.abbrev === 'EDG')?.totalValue ?? 0;

/** The most boxes of a track that can be filled. */
export function mostBoxes(sheet: Sheet, track: DamageTrack): number {
	const { physicalCM, cmOverflow, stunCM } = sheet.derived;
	return { physical: physicalCM + cmOverflow, stun: stunCM, edge: edgeOf(sheet) }[track];
}

/** Whether the character is one who can act on the astral plane. */
export const canProject = ({ magic }: Sheet) =>
	!!magic?.kind && magic.kind !== 'Technomancer' && magic.kind !== 'Adept';

export interface ShareLink {
	id: string;
	token: string;
	createdAt: Date;
}

/** Share links of a character the viewer owns. */
export async function listShares(
	db: AppDb,
	viewer: Viewer,
	characterId: string
): Promise<ShareLink[]> {
	if (!(await getOwnCharacter(db, viewer, characterId))) return [];
	return db
		.select({
			id: schema.characterShares.id,
			token: schema.characterShares.token,
			createdAt: schema.characterShares.createdAt
		})
		.from(schema.characterShares)
		.where(eq(schema.characterShares.characterId, characterId))
		.orderBy(desc(schema.characterShares.createdAt));
}

/** Create a share link with a random 128-bit token. */
export async function createShare(
	db: AppDb,
	viewer: Viewer,
	characterId: string
): Promise<ShareLink | undefined> {
	const row = await getOwnCharacter(db, viewer, characterId);
	if (!row) return undefined;
	const share = {
		id: randomUUID(),
		characterId,
		token: randomBytes(16).toString('base64url'),
		createdBy: viewer.id
	};
	const [created] = await db.insert(schema.characterShares).values(share).returning();
	await db.insert(schema.auditLog).values({
		actorId: viewer.id,
		action: 'character.share',
		targetType: 'character',
		targetId: characterId,
		details: { name: row.name }
	});
	return { id: created.id, token: created.token, createdAt: created.createdAt };
}

/** Revoke a share link. Returns whether one was removed. */
export async function revokeShare(
	db: AppDb,
	viewer: Viewer,
	characterId: string,
	shareId: string
): Promise<boolean> {
	if (!(await getOwnCharacter(db, viewer, characterId))) return false;
	const removed = await db
		.delete(schema.characterShares)
		.where(
			and(
				eq(schema.characterShares.id, shareId),
				eq(schema.characterShares.characterId, characterId)
			)
		)
		.returning({ id: schema.characterShares.id });
	if (removed.length)
		await db.insert(schema.auditLog).values({
			actorId: viewer.id,
			action: 'character.unshare',
			targetType: 'character',
			targetId: characterId,
			details: {}
		});
	return removed.length > 0;
}

/** The character behind a share token, for anyone holding it. */
export async function getSharedCharacter(
	db: AppDb,
	token: string
): Promise<CharacterRow | undefined> {
	if (!token || token.length > 64) return undefined;
	const [row] = await db
		.select({ character: schema.characters })
		.from(schema.characterShares)
		.innerJoin(schema.characters, eq(schema.characters.id, schema.characterShares.characterId))
		.where(eq(schema.characterShares.token, token));
	return row?.character;
}
