// SPDX-License-Identifier: GPL-3.0-or-later
// Notes: titled Markdown in folders. They belong to a user, not to a character, and every query is
// limited to that user: a GM or an admin does not see someone else's. Two notes of each character
// stand for the Notes and Game Notes of a .chum5 file.
import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, gte, isNotNull, isNull, lt, lte, max, sql } from 'drizzle-orm';
import { isRtf, rtfToMarkdown } from '@chummer/chum5';
import type { Character } from '@chummer/engine';
import {
	MAX_NOTE_LENGTH,
	MAX_NOTE_TITLE,
	noteTitle,
	TRASH_DAYS,
	type NoteContent,
	type NoteFolder,
	type NoteItem,
	type NoteVersionItem
} from '#lib/notes.ts';
import type { Viewer } from './characters.ts';
import * as schema from './db/schema.ts';
import { requireRoom } from './quota.ts';
import type { AppDb } from './users.ts';

const { notes, noteFolders: folders, noteVersions: versions } = schema;
type NoteRow = typeof notes.$inferSelect;

/** Most notes and folders of one user, those in the trash included. */
export const MAX_NOTES = 2000;
export const MAX_FOLDERS = 200;
/** Most versions kept of one note; the oldest go first. */
export const MAX_NOTE_VERSIONS = 100;
/** Autosaves join one entry in the history until it is this old. */
const ENTRY_MS = 10 * 60 * 1000;

export class NoteError extends Error {
	constructor(
		message: string,
		readonly status: 400 | 404 | 409 = 400
	) {
		super(message);
	}
}
const gone = () => new NoteError('That note is no longer there.', 404);

/** Postgres cannot store a zero byte in text. */
const clean = (s: string) => s.replaceAll('\0', '');

/** Notes moved over from characters may still be the rich text that Chummer saved. */
const bodyOf = (row: Pick<NoteRow, 'body'>) =>
	isRtf(row.body) ? rtfToMarkdown(row.body) : row.body;

const byPosition = [asc(notes.position), asc(notes.createdAt), asc(notes.id)];

// ---------------------------------------------------------------- the notes of a character

/** A character document as it is stored: its notes are kept here instead. */
export function withoutNotes(doc: Character): Character {
	if (!doc.identity.notes && !doc.identity.gameNotes) return doc;
	return { ...doc, identity: { ...doc.identity, notes: '', gameNotes: '' } };
}

const nextFolder = async (tx: AppDb, ownerId: string) => {
	const [row] = await tx
		.select({ last: max(folders.position), n: count() })
		.from(folders)
		.where(eq(folders.ownerId, ownerId));
	return { position: (row.last ?? 0) + 1, n: row.n };
};

/** The folder of a character, made when it is not there. */
async function characterFolder(tx: AppDb, ownerId: string, characterId: string, name: string) {
	const { position } = await nextFolder(tx, ownerId);
	const [made] = await tx
		.insert(folders)
		.values({ id: randomUUID(), ownerId, characterId, name: noteTitle(name), position })
		.onConflictDoNothing({ target: folders.characterId })
		.returning({ id: folders.id });
	if (made) return made.id;
	const [found] = await tx
		.select({ id: folders.id })
		.from(folders)
		.where(eq(folders.characterId, characterId));
	return found.id;
}

/** Give a new character its folder, with the two notes that a .chum5 file has. */
export async function addCharacterNotes(
	tx: AppDb,
	c: { ownerId: string; characterId: string; name: string; notes?: string; gameNotes?: string }
) {
	const { ownerId, characterId } = c;
	const folderId = await characterFolder(tx, ownerId, characterId, c.name);
	const note = { ownerId, folderId, characterId };
	await tx.insert(notes).values([
		{
			...note,
			id: randomUUID(),
			chummer: 'notes',
			title: 'Notes',
			body: clean(c.notes ?? ''),
			position: 1
		},
		{
			...note,
			id: randomUUID(),
			chummer: 'gameNotes',
			title: 'Game Notes',
			body: clean(c.gameNotes ?? ''),
			position: 2
		}
	]);
}

/** Copy the notes in a character's folder for a copy of the character. */
export async function copyCharacterNotes(
	tx: AppDb,
	c: { ownerId: string; from: string; to: string; name: string }
) {
	const rows = await tx
		.select({ note: notes })
		.from(notes)
		.innerJoin(folders, eq(folders.id, notes.folderId))
		.where(and(eq(folders.characterId, c.from), isNull(notes.deletedAt)))
		.orderBy(...byPosition);
	const folderId = await characterFolder(tx, c.ownerId, c.to, c.name);
	if (!rows.length) return;
	await tx.insert(notes).values(
		rows.map(({ note: { title, body, chummer, characterId } }, i) => ({
			id: randomUUID(),
			ownerId: c.ownerId,
			folderId,
			// Another character's Notes may have been moved into this folder.
			...(chummer && characterId === c.from ? { characterId: c.to, chummer } : {}),
			title,
			body,
			position: i + 1
		}))
	);
}

/** Keep the name of a character's folder the character's, unless its owner gave it another. */
export async function renameCharacterFolder(tx: AppDb, id: string, from: string, to: string) {
	await tx
		.update(folders)
		.set({ name: noteTitle(to) })
		.where(and(eq(folders.characterId, id), eq(folders.name, noteTitle(from))));
}

/** What a .chum5 file gets as Notes and Game Notes: blank for notes deleted, or not the viewer's. */
export async function notesForExport(db: AppDb, viewer: Viewer, characterId: string) {
	const rows = await db
		.select({ chummer: notes.chummer, body: notes.body })
		.from(notes)
		.where(
			and(
				eq(notes.ownerId, viewer.id),
				eq(notes.characterId, characterId),
				isNotNull(notes.chummer),
				isNull(notes.deletedAt)
			)
		);
	const of = (field: string) => rows.filter((r) => r.chummer === field).map(bodyOf)[0] ?? '';
	return { notes: of('notes'), gameNotes: of('gameNotes') };
}

/** The notes in a character's folder, for its owner. Anyone else gets undefined. */
export async function characterNotes(
	db: AppDb,
	viewer: Viewer,
	character: { id: string; ownerId: string }
): Promise<NoteItem[] | undefined> {
	if (character.ownerId !== viewer.id) return undefined;
	return db
		.select(ITEM)
		.from(notes)
		.innerJoin(folders, eq(folders.id, notes.folderId))
		.where(
			and(
				eq(folders.characterId, character.id),
				eq(notes.ownerId, viewer.id),
				isNull(notes.deletedAt)
			)
		)
		.orderBy(...byPosition);
}

// ---------------------------------------------------------------- lists

const ITEM = {
	id: notes.id,
	title: notes.title,
	folderId: notes.folderId,
	updatedAt: notes.updatedAt
};

/** Delete notes that were in anyone's trash for too long. */
const purge = (db: AppDb) => db.delete(notes).where(lt(notes.deletedAt, trashEnd()));

const trashEnd = () => new Date(Date.now() - TRASH_DAYS * 24 * 60 * 60 * 1000);

/** All of a user's notes outside the trash, by folder. */
export async function listNotes(
	db: AppDb,
	viewer: Viewer
): Promise<{ folders: NoteFolder[]; loose: NoteItem[] }> {
	await purge(db);
	const [groups, items] = await Promise.all([
		db
			.select({ id: folders.id, name: folders.name, characterId: folders.characterId })
			.from(folders)
			.where(eq(folders.ownerId, viewer.id))
			.orderBy(asc(folders.position), asc(folders.createdAt), asc(folders.id)),
		db
			.select(ITEM)
			.from(notes)
			.where(and(eq(notes.ownerId, viewer.id), isNull(notes.deletedAt)))
			.orderBy(...byPosition)
	]);
	return {
		folders: groups.map((f) => ({ ...f, notes: items.filter((n) => n.folderId === f.id) })),
		loose: items.filter((n) => n.folderId === null)
	};
}

/** The user's trash, latest first. */
export async function listTrash(db: AppDb, viewer: Viewer) {
	await purge(db);
	return db
		.select({
			id: notes.id,
			title: notes.title,
			deletedAt: sql<Date>`${notes.deletedAt}`.mapWith(notes.deletedAt)
		})
		.from(notes)
		.where(and(eq(notes.ownerId, viewer.id), isNotNull(notes.deletedAt)))
		.orderBy(desc(notes.deletedAt), asc(notes.id));
}

// ---------------------------------------------------------------- one note

const mine = (viewer: Viewer, id: string) => and(eq(notes.ownerId, viewer.id), eq(notes.id, id));

/** A note outside the trash. In a transaction, `lock` makes other changes to it wait. */
async function rowOf(db: AppDb, viewer: Viewer, id: string, lock = false) {
	const found = db
		.select()
		.from(notes)
		.where(and(mine(viewer, id), isNull(notes.deletedAt)));
	const [row] = await (lock ? found.for('update') : found);
	return row as NoteRow | undefined;
}

const contentOf = (row: NoteRow): NoteContent => ({
	id: row.id,
	title: row.title,
	body: bodyOf(row),
	version: row.version
});

export async function getNote(db: AppDb, viewer: Viewer, id: string) {
	const row = await rowOf(db, viewer, id);
	return row && { ...contentOf(row), folderId: row.folderId };
}

const requireFolder = async (db: AppDb, viewer: Viewer, id: string) => {
	const [row] = await db
		.select()
		.from(folders)
		.where(and(eq(folders.ownerId, viewer.id), eq(folders.id, id)))
		.for('update');
	if (!row) throw new NoteError('That folder is no longer there.', 404);
	return row;
};

/** Start a note at the end of a folder, of a character's folder, or of the notes in none. */
export async function createNote(
	db: AppDb,
	viewer: Viewer,
	input: { title?: string; folderId?: string; characterId?: string }
): Promise<string> {
	return db.transaction(async (tx) => {
		let folderId: string | null = null;
		if (input.characterId) {
			const [character] = await tx
				.select({ name: schema.characters.name })
				.from(schema.characters)
				.where(
					and(eq(schema.characters.id, input.characterId), eq(schema.characters.ownerId, viewer.id))
				);
			if (!character) throw new NoteError('Character not found', 404);
			folderId = await characterFolder(tx, viewer.id, input.characterId, character.name);
		} else if (input.folderId) folderId = (await requireFolder(tx, viewer, input.folderId)).id;
		const [{ n }] = await tx.select({ n: count() }).from(notes).where(eq(notes.ownerId, viewer.id));
		if (n >= MAX_NOTES)
			throw new NoteError(`You can have ${MAX_NOTES} notes. Delete some, also from the trash.`);
		const [{ last }] = await tx
			.select({ last: max(notes.position) })
			.from(notes)
			.where(inFolder(viewer, folderId));
		const id = randomUUID();
		await tx.insert(notes).values({
			id,
			ownerId: viewer.id,
			folderId,
			title: noteTitle(clean(input.title ?? '')),
			position: (last ?? 0) + 1
		});
		return id;
	});
}

export interface NoteSave {
	title: string;
	body: string;
	/** The version that was changed. */
	version: number;
	/** Saved by hand: the next save starts another entry in the history. */
	keep?: boolean;
	/** Do not join the latest entry, which stays as it is: another version is put back. */
	apart?: boolean;
}

/**
 * Save what was typed. Returns the note's new version, or the note as it is now when someone saved
 * it since `version`; nothing is changed then.
 */
export async function saveNote(
	db: AppDb,
	viewer: Viewer,
	id: string,
	input: NoteSave,
	quota?: number
): Promise<{ version: number; title: string } | { conflict: NoteContent }> {
	const title = noteTitle(clean(input.title));
	const body = clean(input.body);
	if (body.length > MAX_NOTE_LENGTH)
		throw new NoteError('This note is too long to save. Move part of it to another note.');
	return db.transaction(async (tx) => {
		const row = await rowOf(tx, viewer, id, true);
		if (!row) throw gone();
		const same = row.title === title && row.body === body;
		if (row.version !== input.version && !same) return { conflict: contentOf(row) };
		const latest = async () =>
			(
				await tx
					.select()
					.from(versions)
					.where(eq(versions.noteId, id))
					.orderBy(desc(versions.version))
					.limit(1)
			).at(0);
		let last = await latest();
		if (same) {
			if (input.keep && last)
				await tx.update(versions).set({ open: false }).where(eq(versions.id, last.id));
			return { version: row.version, title };
		}
		if (body.length > row.body.length || input.apart)
			await requireRoom(tx, viewer.id, Buffer.byteLength(body), quota);
		// What the note was before its first save is worth going back to, unless it was empty.
		if (!last && row.body)
			[last] = await tx
				.insert(versions)
				.values({
					id: randomUUID(),
					noteId: id,
					actorId: viewer.id,
					title: row.title,
					body: bodyOf(row),
					version: row.version,
					open: false,
					startedAt: row.updatedAt,
					savedAt: row.updatedAt
				})
				.returning();
		const now = new Date();
		const version = row.version + 1;
		await tx.update(notes).set({ title, body, version, updatedAt: now }).where(eq(notes.id, id));
		const entry = { title, body, version, open: !input.keep, savedAt: now };
		const joins =
			last?.open &&
			!input.apart &&
			last.actorId === viewer.id &&
			now.getTime() - last.startedAt.getTime() < ENTRY_MS;
		if (joins) await tx.update(versions).set(entry).where(eq(versions.id, last!.id));
		else {
			await tx
				.insert(versions)
				.values({ ...entry, id: randomUUID(), noteId: id, actorId: viewer.id, startedAt: now });
			const [oldest] = await tx
				.select({ version: versions.version })
				.from(versions)
				.where(eq(versions.noteId, id))
				.orderBy(desc(versions.version))
				.offset(MAX_NOTE_VERSIONS)
				.limit(1);
			if (oldest)
				await tx
					.delete(versions)
					.where(and(eq(versions.noteId, id), lte(versions.version, oldest.version)));
		}
		return { version, title };
	});
}

/** A note's history, newest first. */
export async function noteHistory(
	db: AppDb,
	viewer: Viewer,
	id: string
): Promise<NoteVersionItem[]> {
	if (!(await rowOf(db, viewer, id))) throw gone();
	const rows = await db
		.select({ version: versions.version, title: versions.title, savedAt: versions.savedAt })
		.from(versions)
		.where(eq(versions.noteId, id))
		.orderBy(desc(versions.version));
	return rows.map((r) => ({ ...r, savedAt: r.savedAt.toISOString() }));
}

/** One entry of it. */
export async function noteVersion(
	db: AppDb,
	viewer: Viewer,
	id: string,
	version: number
): Promise<{ title: string; body: string }> {
	if (!(await rowOf(db, viewer, id))) throw gone();
	const [row] = Number.isSafeInteger(version)
		? await db
				.select({ title: versions.title, body: versions.body })
				.from(versions)
				.where(and(eq(versions.noteId, id), eq(versions.version, version)))
		: [];
	if (!row) throw new NoteError('That version is no longer there.', 404);
	return row;
}

// ---------------------------------------------------------------- order, folders and trash

const inFolder = (viewer: Viewer, folderId: string | null) =>
	and(
		eq(notes.ownerId, viewer.id),
		folderId === null ? isNull(notes.folderId) : eq(notes.folderId, folderId),
		isNull(notes.deletedAt)
	);

/** The ids with `id` put before `before`, or last. */
function placed(ids: string[], id: string, before: string | null): string[] {
	const others = ids.filter((x) => x !== id);
	const at = before === null ? -1 : others.indexOf(before);
	others.splice(at < 0 ? others.length : at, 0, id);
	return others;
}

/** Put a note in a folder (null: in none), before another note there or last. */
export async function moveNote(
	db: AppDb,
	viewer: Viewer,
	id: string,
	to: { folderId: string | null; before: string | null }
) {
	await db.transaction(async (tx) => {
		if (to.folderId !== null) await requireFolder(tx, viewer, to.folderId);
		if (!(await rowOf(tx, viewer, id, true))) throw gone();
		const there = await tx
			.select({ id: notes.id })
			.from(notes)
			.where(inFolder(viewer, to.folderId))
			.orderBy(...byPosition);
		const order = placed(
			there.map((n) => n.id),
			id,
			to.before
		);
		for (const [i, note] of order.entries())
			await tx
				.update(notes)
				.set({ position: i + 1, ...(note === id ? { folderId: to.folderId } : {}) })
				.where(eq(notes.id, note));
	});
}

const folderName = (name: string) => {
	const out = clean(name).replace(/\s+/g, ' ').trim().slice(0, MAX_NOTE_TITLE);
	if (!out) throw new NoteError('Give the folder a name.');
	return out;
};

export async function createFolder(db: AppDb, viewer: Viewer, name: string): Promise<string> {
	const { position, n } = await nextFolder(db, viewer.id);
	if (n >= MAX_FOLDERS) throw new NoteError(`You can have ${MAX_FOLDERS} folders.`);
	const id = randomUUID();
	await db.insert(folders).values({ id, ownerId: viewer.id, name: folderName(name), position });
	return id;
}

export async function renameFolder(db: AppDb, viewer: Viewer, id: string, name: string) {
	const [row] = await db
		.update(folders)
		.set({ name: folderName(name) })
		.where(and(eq(folders.ownerId, viewer.id), eq(folders.id, id)))
		.returning({ id: folders.id });
	if (!row) throw new NoteError('That folder is no longer there.', 404);
}

/** Put a folder before another one, or last. */
export async function moveFolder(db: AppDb, viewer: Viewer, id: string, before: string | null) {
	await db.transaction(async (tx) => {
		await requireFolder(tx, viewer, id);
		const all = await tx
			.select({ id: folders.id })
			.from(folders)
			.where(eq(folders.ownerId, viewer.id))
			.orderBy(asc(folders.position), asc(folders.createdAt), asc(folders.id));
		const order = placed(
			all.map((f) => f.id),
			id,
			before
		);
		for (const [i, folder] of order.entries())
			await tx
				.update(folders)
				.set({ position: i + 1 })
				.where(eq(folders.id, folder));
	});
}

/** Delete a folder and put its notes in the trash. */
export async function deleteFolder(db: AppDb, viewer: Viewer, id: string) {
	await db.transaction(async (tx) => {
		await requireFolder(tx, viewer, id);
		await tx.update(notes).set({ deletedAt: new Date() }).where(inFolder(viewer, id));
		await tx.delete(folders).where(eq(folders.id, id));
	});
}

export async function trashNote(db: AppDb, viewer: Viewer, id: string) {
	const [row] = await db
		.update(notes)
		.set({ deletedAt: new Date() })
		.where(and(mine(viewer, id), isNull(notes.deletedAt)))
		.returning({ id: notes.id });
	if (!row) throw gone();
}

/** Take a note out of the trash, to the end of its folder. A folder that is gone does not return. */
export async function restoreNote(db: AppDb, viewer: Viewer, id: string) {
	await db.transaction(async (tx) => {
		const [row] = await tx
			.update(notes)
			.set({ deletedAt: null })
			.where(and(mine(viewer, id), gte(notes.deletedAt, trashEnd())))
			.returning({ folderId: notes.folderId });
		if (!row) throw gone();
		await moveNote(tx, viewer, id, { folderId: row.folderId, before: null });
	});
}

/** Delete one note in the trash for good, or all of them. */
export async function emptyTrash(db: AppDb, viewer: Viewer, id?: string) {
	await db
		.delete(notes)
		.where(
			and(
				eq(notes.ownerId, viewer.id),
				isNotNull(notes.deletedAt),
				id === undefined ? undefined : eq(notes.id, id)
			)
		);
}
