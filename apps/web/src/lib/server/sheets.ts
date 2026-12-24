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
import { getCharacter, itemIds, type CharacterRow, type Viewer } from './characters.ts';
import * as schema from './db/schema.ts';
import { descriptionsOf } from './descriptions.ts';
import type { Description } from '#lib/rules/descriptions.ts';
import { compileRulesetById, loadBundle } from './rules/rulesets.ts';
import type { PackStorage } from './rules/storage.ts';
import type { AppDb } from './users.ts';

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
	const [row] = await db
		.select({
			saved: schema.characterImports.savedImprovements,
			report: schema.characterImports.report
		})
		.from(schema.characterImports)
		.where(eq(schema.characterImports.characterId, characterId))
		.orderBy(desc(schema.characterImports.importedAt))
		.limit(1);
	const collected = collectImprovements(doc, rules).improvements;
	if (!row) return collected;
	const imported = (row.report as { itemIds?: string[] }).itemIds;
	return mergeImprovements(row.saved as Improvement[], collected, doc, new Set(imported ?? []));
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Saved improvements of items still owned, plus the engine's improvements of items added since the
 * import (ids not in `imported`) and of the custom improvements. Without the import's ids, no
 * item's improvements are added.
 */
export function mergeImprovements(
	saved: Improvement[],
	collected: Improvement[],
	doc: Character,
	imported: Set<string>
): Improvement[] {
	const ids = itemIds(doc);
	const added = (id: string) => imported.size > 0 && ids.has(id) && !imported.has(id);
	// Custom improvements are the document's own choices, so the engine's copy always wins.
	const custom = (i: Improvement) => i.custom || i.source === 'Custom';
	return [
		...saved.filter(
			(i) => !custom(i) && (!GUID.test(i.sourceName) || ids.has(i.sourceName.toLowerCase()))
		),
		...collected.filter((i) => custom(i) || added(i.sourceName.toLowerCase()))
	];
}

/** Build the sheet of a character row. The caller checks access. */
export async function sheetFor(db: AppDb, storage: PackStorage, row: CharacterRow): Promise<Sheet> {
	return (await buildFor(db, storage, row)).sheet;
}

async function buildFor(db: AppDb, storage: PackStorage, row: CharacterRow) {
	const rules = await rulesFor(db, storage, row);
	const doc = parseCharacter(row.doc);
	const improvements = await improvementsFor(db, row.id, doc, rules);
	return { doc, rules, sheet: buildSheet(doc, { rules, improvements }) };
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
}> {
	const { doc, rules, sheet } = await buildFor(db, storage, row);
	const info = characterItemInfo(doc, rules, sheet);
	const refs = Object.values(info).flatMap((i) => (i.record ? [i.record] : []));
	return { sheet, info, descriptions: await descriptionsOf(db, refs) };
}

export type DamageTrack = 'physical' | 'stun' | 'edge';

/**
 * Set the boxes filled on a condition monitor. Only the owner (or an admin) may; the value is
 * clamped to 0..max. Returns the new condition, or undefined when the character is not found.
 */
export async function setDamage(
	db: AppDb,
	viewer: Viewer,
	id: string,
	track: DamageTrack,
	value: number,
	max: number
): Promise<{ physical: number; stun: number; edge: number } | undefined> {
	const row = await getCharacter(db, viewer, id);
	if (!row) return undefined;
	const doc = parseCharacter(row.doc);
	const filled = Math.max(0, Math.min(Math.trunc(value) || 0, Math.max(0, max)));
	doc.condition = { ...doc.condition, [track]: filled };
	await db
		.update(schema.characters)
		.set({ doc, version: row.version + 1, updatedAt: new Date() })
		.where(eq(schema.characters.id, id));
	return doc.condition;
}

export interface ShareLink {
	id: string;
	token: string;
	createdAt: Date;
}

/** Share links of a character the viewer may open. */
export async function listShares(
	db: AppDb,
	viewer: Viewer,
	characterId: string
): Promise<ShareLink[]> {
	if (!(await getCharacter(db, viewer, characterId))) return [];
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
	const row = await getCharacter(db, viewer, characterId);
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
	if (!(await getCharacter(db, viewer, characterId))) return false;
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
