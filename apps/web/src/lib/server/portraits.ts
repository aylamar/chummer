// SPDX-License-Identifier: GPL-3.0-or-later
// Character portraits (Chummer's mugshots). Images live in their own table so the character
// document stays small; every query is scoped through getCharacter (owner or admin).
// Port of Chummer/Backend/Characters/Character.cs: LoadMugshots, SaveMugshots, MainMugshot.
import { randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import { getCharacter, type Viewer } from './characters.ts';
import * as schema from './db/schema.ts';
import { requireRoom } from './quota.ts';
import { getSharedCharacter } from './sheets.ts';
import type { AppDb } from './users.ts';

/** The largest portrait we keep, in bytes. */
export const MAX_PORTRAIT_BYTES = 5 * 1024 * 1024;
/** Most portraits a character may have. */
export const MAX_PORTRAITS = 12;

/** The image type of a file, from its first bytes. SVG and other types are refused. */
export function sniffImage(bytes: Uint8Array): string | undefined {
	const b = (i: number) => bytes[i];
	if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) return 'image/png';
	if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return 'image/jpeg';
	if (b(0) === 0x47 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x38) return 'image/gif';
	const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
	if (bytes.length > 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
	return undefined;
}

export class PortraitError extends Error {}

export interface PortraitInfo {
	id: string;
	position: number;
	main: boolean;
	mime: string;
}

const columns = {
	id: schema.characterPortraits.id,
	position: schema.characterPortraits.position,
	main: schema.characterPortraits.main,
	mime: schema.characterPortraits.mime
};

async function rows(db: AppDb, characterId: string): Promise<PortraitInfo[]> {
	return db
		.select(columns)
		.from(schema.characterPortraits)
		.where(eq(schema.characterPortraits.characterId, characterId))
		.orderBy(asc(schema.characterPortraits.position));
}

/** A character's portraits, without their image data. */
export async function listPortraits(
	db: AppDb,
	viewer: Viewer,
	characterId: string
): Promise<PortraitInfo[]> {
	if (!(await getCharacter(db, viewer, characterId))) return [];
	return rows(db, characterId);
}

async function imageOf(db: AppDb, characterId: string, portraitId?: string) {
	const [row] = await db
		.select({ mime: schema.characterPortraits.mime, data: schema.characterPortraits.data })
		.from(schema.characterPortraits)
		.where(
			portraitId
				? and(
						eq(schema.characterPortraits.characterId, characterId),
						eq(schema.characterPortraits.id, portraitId)
					)
				: and(
						eq(schema.characterPortraits.characterId, characterId),
						eq(schema.characterPortraits.main, true)
					)
		)
		.limit(1);
	return row;
}

/** One portrait's image, or the main one without an id. */
export async function getPortrait(
	db: AppDb,
	viewer: Viewer,
	characterId: string,
	portraitId?: string
): Promise<{ mime: string; data: Buffer } | undefined> {
	if (!(await getCharacter(db, viewer, characterId))) return undefined;
	return imageOf(db, characterId, portraitId);
}

/** The main portrait of a character shared by link. */
export async function getSharedPortrait(db: AppDb, token: string) {
	const row = await getSharedCharacter(db, token);
	return row ? imageOf(db, row.id) : undefined;
}

/**
 * Store images for a character the caller has already checked, after its other portraits. `main`
 * is an index into `images`; with none, the first image becomes main if there is no main yet.
 * Images that are not PNG, JPEG, GIF or WebP, or too large, are skipped. Returns the new ids.
 */
export async function storePortraits(
	db: AppDb,
	characterId: string,
	images: readonly Uint8Array[],
	main?: number
): Promise<string[]> {
	const existing = await rows(db, characterId);
	let position = existing.length;
	let hasMain = existing.some((p) => p.main);
	if (main !== undefined && main >= 0 && main < images.length && hasMain) {
		await db
			.update(schema.characterPortraits)
			.set({ main: false })
			.where(eq(schema.characterPortraits.characterId, characterId));
		hasMain = false;
	}
	const ids: string[] = [];
	for (const [i, bytes] of images.entries()) {
		const mime = sniffImage(bytes);
		if (!mime || bytes.byteLength > MAX_PORTRAIT_BYTES || position >= MAX_PORTRAITS) continue;
		const isMain = main !== undefined && main >= 0 ? i === main : !hasMain;
		if (isMain) hasMain = true;
		const id = randomUUID();
		await db.insert(schema.characterPortraits).values({
			id,
			characterId,
			position: position++,
			main: isMain,
			mime,
			data: Buffer.from(bytes)
		});
		ids.push(id);
	}
	return ids;
}

/** Add an uploaded portrait to a character the viewer may edit. */
export async function addPortrait(
	db: AppDb,
	viewer: Viewer,
	characterId: string,
	bytes: Uint8Array,
	quota?: number
): Promise<string> {
	const character = await getCharacter(db, viewer, characterId);
	if (!character) throw new PortraitError('Character not found.');
	if (bytes.byteLength > MAX_PORTRAIT_BYTES)
		throw new PortraitError('The image is too large (5 MB at most).');
	if (!sniffImage(bytes)) throw new PortraitError('Upload a PNG, JPEG, GIF or WebP image.');
	if ((await rows(db, characterId)).length >= MAX_PORTRAITS)
		throw new PortraitError(`A character can have ${MAX_PORTRAITS} portraits at most.`);
	await requireRoom(db, character.ownerId, bytes.byteLength, quota);
	const [id] = await storePortraits(db, characterId, [bytes]);
	return id;
}

/** Make one portrait the main one. */
export async function setMainPortrait(
	db: AppDb,
	viewer: Viewer,
	characterId: string,
	portraitId: string
): Promise<boolean> {
	if (!(await getCharacter(db, viewer, characterId))) return false;
	const list = await rows(db, characterId);
	if (!list.some((p) => p.id === portraitId)) return false;
	for (const p of list)
		await db
			.update(schema.characterPortraits)
			.set({ main: p.id === portraitId })
			.where(eq(schema.characterPortraits.id, p.id));
	return true;
}

/** Remove a portrait; the next one becomes main if the main one goes. */
export async function removePortrait(
	db: AppDb,
	viewer: Viewer,
	characterId: string,
	portraitId: string
): Promise<boolean> {
	if (!(await getCharacter(db, viewer, characterId))) return false;
	const list = await rows(db, characterId);
	const gone = list.find((p) => p.id === portraitId);
	if (!gone) return false;
	await db.delete(schema.characterPortraits).where(eq(schema.characterPortraits.id, portraitId));
	const rest = list.filter((p) => p.id !== portraitId);
	for (const [i, p] of rest.entries())
		await db
			.update(schema.characterPortraits)
			.set({ position: i, main: p.main || (gone.main && i === 0) })
			.where(eq(schema.characterPortraits.id, p.id));
	return true;
}

/** The portraits as Chummer saves them: base64 images and the main one's index (-1 for none). */
export async function portraitsForExport(
	db: AppDb,
	characterId: string
): Promise<{ mugshots: string[]; main: number }> {
	const list = await db
		.select({ main: schema.characterPortraits.main, data: schema.characterPortraits.data })
		.from(schema.characterPortraits)
		.where(eq(schema.characterPortraits.characterId, characterId))
		.orderBy(asc(schema.characterPortraits.position));
	return {
		mugshots: list.map((p) => p.data.toString('base64')),
		main: list.findIndex((p) => p.main)
	};
}
