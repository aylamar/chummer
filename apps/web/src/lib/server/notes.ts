// SPDX-License-Identifier: GPL-3.0-or-later
// Notes: titled Markdown in folders. They belong to a user, not to a character. Others, GMs and admins
// included, get only to those that are shared with them (note-shares.ts). Two notes of each character
// stand for the Notes and Game Notes of a .chum5 file.
import { createHash, randomUUID } from 'node:crypto';
import {
	and,
	asc,
	count,
	desc,
	eq,
	gte,
	inArray,
	isNotNull,
	isNull,
	lt,
	lte,
	max,
	sql
} from 'drizzle-orm';
import * as Y from 'yjs';
import { isRtf, rtfToMarkdown } from '@chummer/chum5';
import type { Character } from '@chummer/engine';
import {
	folderAndInside,
	folderPath,
	fromBase64,
	MAX_FOLDER_DEPTH,
	MAX_NOTE_LENGTH,
	MAX_NOTE_TITLE,
	NOTE_BODY,
	NOTE_META,
	noteTitle,
	toBase64,
	TRASH_DAYS,
	type NoteContent,
	type NoteFolder,
	type NoteItem,
	type NoteVersionItem,
	type SharedNotes
} from '#lib/notes.ts';
import type { Viewer } from './characters.ts';
import * as schema from './db/schema.ts';
import { NoteError } from './note-error.ts';
import { folderAccess, listShared, noteAccess } from './note-shares.ts';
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

const gone = () => new NoteError('That note is no longer there.', 404);

/** The editor counts a line's end as one character, so the shared document must have one there. */
const oneLineEnd = (s: string) => s.replace(/\r\n?/g, '\n');

/** Postgres cannot store a zero byte in text. */
const clean = (s: string) => s.replaceAll('\0', '');

/** Notes moved over from characters may still be the rich text that Chummer saved. */
const bodyOf = (row: Pick<NoteRow, 'body'>) =>
	oneLineEnd(isRtf(row.body) ? rtfToMarkdown(row.body) : row.body);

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
	updatedAt: notes.updatedAt,
	shared: sql<boolean>`exists (select 1 from ${schema.noteShares} where ${schema.noteShares.noteId} = "notes"."id")`
};

/** Delete notes that were in anyone's trash for too long. */
const purge = (db: AppDb) => db.delete(notes).where(lt(notes.deletedAt, trashEnd()));

const trashEnd = () => new Date(Date.now() - TRASH_DAYS * 24 * 60 * 60 * 1000);

/** All of a user's notes outside the trash, by folder, and those shared with them. */
export async function listNotes(
	db: AppDb,
	viewer: Viewer
): Promise<{ folders: NoteFolder[]; loose: NoteItem[]; shared: SharedNotes[] }> {
	await purge(db);
	const [groups, items, shared] = await Promise.all([
		db
			.select({
				id: folders.id,
				name: folders.name,
				characterId: folders.characterId,
				parentId: folders.parentId,
				shared: sql<boolean>`exists (select 1 from ${schema.noteShares} where ${schema.noteShares.folderId} = "note_folders"."id")`
			})
			.from(folders)
			.where(eq(folders.ownerId, viewer.id))
			.orderBy(asc(folders.position), asc(folders.createdAt), asc(folders.id)),
		db
			.select(ITEM)
			.from(notes)
			.where(and(eq(notes.ownerId, viewer.id), isNull(notes.deletedAt)))
			.orderBy(...byPosition),
		listShared(db, viewer)
	]);
	return {
		folders: groups.map((f) => ({ ...f, notes: items.filter((n) => n.folderId === f.id) })),
		loose: items.filter((n) => n.folderId === null),
		shared
	};
}

/** Changes when the list looks different: another order, title or share. */
export const listStamp = (list: Awaited<ReturnType<typeof listNotes>>) =>
	createHash('sha256')
		.update(
			JSON.stringify(list, (key, value: unknown) => (key === 'updatedAt' ? undefined : value))
		)
		.digest('base64url');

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

/** Whether it is the user's own note, outside the trash. Other changes to it then wait. */
async function lockOwn(tx: AppDb, viewer: Viewer, id: string) {
	const [row] = await tx
		.select({ id: notes.id })
		.from(notes)
		.where(and(mine(viewer, id), isNull(notes.deletedAt)))
		.for('update');
	return row !== undefined;
}

/** Most bytes a shared document may take. It also remembers where text was deleted. */
const MAX_STATE = 5 * 1024 * 1024;

const documentOf = (state: Uint8Array): Y.Doc => {
	const doc = new Y.Doc();
	Y.applyUpdate(doc, state);
	return doc;
};
/** What a document says. Anyone who may write can put anything in it, also something that is no text. */
function read(doc: Y.Doc) {
	const title: unknown = doc.getMap(NOTE_META).get('title');
	// eslint-disable-next-line @typescript-eslint/no-base-to-string -- a Y.Text's string is its text
	const body = doc.getText(NOTE_BODY).toString();
	return { title: noteTitle(clean(typeof title === 'string' ? title : '')), body: clean(body) };
}

/**
 * The document of a note, made on first use. Everyone has to start from the same one: two made of the
 * same text would merge into the text twice. Hence the lock, which the caller holds.
 */
async function stateOf(tx: AppDb, row: NoteRow): Promise<Buffer> {
	if (row.state) return row.state;
	const doc = new Y.Doc();
	doc.transact(() => {
		doc.getMap(NOTE_META).set('title', row.title);
		doc.getText(NOTE_BODY).insert(0, bodyOf(row));
	});
	const state = Buffer.from(Y.encodeStateAsUpdate(doc));
	await tx.update(notes).set({ state }).where(eq(notes.id, row.id));
	return state;
}

const locked = async (tx: AppDb, id: string) => {
	const [row] = await tx
		.select()
		.from(notes)
		.where(and(eq(notes.id, id), isNull(notes.deletedAt)))
		.for('update');
	return row as NoteRow | undefined;
};

/** A note that the viewer owns or that is shared with them. */
export async function getNote(
	db: AppDb,
	viewer: Viewer,
	id: string
): Promise<NoteContent | undefined> {
	const allowed = await noteAccess(db, viewer, id);
	if (!allowed) return undefined;
	return db.transaction(async (tx) => {
		const row = await locked(tx, id);
		if (!row) return undefined;
		return {
			id,
			title: row.title,
			body: bodyOf(row),
			state: toBase64(await stateOf(tx, row)),
			access: allowed.access,
			owner: allowed.owner
		};
	});
}

const requireFolder = async (db: AppDb, viewer: Pick<Viewer, 'id'>, id: string) => {
	const [row] = await db
		.select()
		.from(folders)
		.where(and(eq(folders.ownerId, viewer.id), eq(folders.id, id)))
		.for('update');
	if (!row) throw new NoteError('That folder is no longer there.', 404);
	return row;
};

/**
 * Start a note at the end of a folder, of a character's folder, or of the notes in none. In a folder
 * that someone shares, the note is theirs like the rest of it: whoever adds it can write in it for as
 * long as they can in the folder.
 */
export async function createNote(
	db: AppDb,
	viewer: Viewer,
	input: { title?: string; folderId?: string; characterId?: string }
): Promise<string> {
	return db.transaction(async (tx) => {
		let folderId: string | null = null;
		let owner: Pick<Viewer, 'id'> = viewer;
		if (input.characterId) {
			const [character] = await tx
				.select({ name: schema.characters.name })
				.from(schema.characters)
				.where(
					and(eq(schema.characters.id, input.characterId), eq(schema.characters.ownerId, viewer.id))
				);
			if (!character) throw new NoteError('Character not found', 404);
			folderId = await characterFolder(tx, viewer.id, input.characterId, character.name);
		} else if (input.folderId) {
			const shared = await folderAccess(tx, viewer, input.folderId);
			if (shared?.access === 'read')
				throw new NoteError('You can read the notes in this folder, not add to them.', 403);
			if (shared) owner = { id: shared.ownerId };
			folderId = (await requireFolder(tx, owner, input.folderId)).id;
		}
		const [{ n }] = await tx.select({ n: count() }).from(notes).where(eq(notes.ownerId, owner.id));
		if (n >= MAX_NOTES)
			throw new NoteError(
				owner === viewer
					? `You can have ${MAX_NOTES} notes. Delete some, also from the trash.`
					: `The owner of this folder has ${MAX_NOTES} notes, which is the most possible.`
			);
		const [{ last }] = await tx
			.select({ last: max(notes.position) })
			.from(notes)
			.where(inFolder(owner, folderId));
		const id = randomUUID();
		await tx.insert(notes).values({
			id,
			ownerId: owner.id,
			folderId,
			title: noteTitle(clean(input.title ?? '')),
			position: (last ?? 0) + 1
		});
		return id;
	});
}

export interface NoteSave {
	/** A Yjs update in base64: what was typed. It merges with what others typed meanwhile. */
	update?: string;
	/** Saved by hand: the next save starts another entry in the history. */
	keep?: boolean;
	/** Do not join the latest entry, which stays as it is: another version is put back. */
	apart?: boolean;
}

/** Save what someone typed. The caller passes the update on to the others who have the note open. */
export async function saveNote(
	db: AppDb,
	viewer: Viewer,
	id: string,
	input: NoteSave,
	quota?: number
): Promise<{ title: string; version: number }> {
	return db.transaction(async (tx) => {
		const row = await locked(tx, id);
		const allowed = row && (await noteAccess(tx, viewer, id));
		if (!row || !allowed) throw gone();
		if (allowed.access === 'read')
			throw new NoteError('You can read this note, not change it.', 403);
		if (input.apart && allowed.access !== 'owner')
			throw new NoteError('Only the owner of a note can restore an earlier version.', 403);
		const before = await stateOf(tx, row);
		const was = { title: row.title, body: bodyOf(row) };
		let now = was;
		let state = before;
		if (input.update) {
			try {
				const doc = documentOf(before);
				Y.applyUpdate(doc, fromBase64(input.update));
				now = read(doc);
				if (now.body !== oneLineEnd(now.body)) throw new Error('not written by the editor');
				state = Buffer.from(Y.encodeStateAsUpdate(doc));
			} catch {
				throw new NoteError('The change could not be read. Reload the page and try again.');
			}
		}
		if (now.body.length > MAX_NOTE_LENGTH || state.length > MAX_STATE)
			throw new NoteError('This note is too long to save. Move part of it to another note.');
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
		if (now.title === was.title && now.body === was.body) {
			if (!state.equals(before)) await tx.update(notes).set({ state }).where(eq(notes.id, id));
			if (input.keep && last)
				await tx.update(versions).set({ open: false }).where(eq(versions.id, last.id));
			return { version: row.version, title: row.title };
		}
		if (now.body.length > was.body.length || input.apart)
			await requireRoom(tx, row.ownerId, Buffer.byteLength(now.body), quota);
		// What the note was before its first save is worth going back to, unless it was empty.
		if (!last && was.body)
			[last] = await tx
				.insert(versions)
				.values({
					id: randomUUID(),
					noteId: id,
					actorId: row.ownerId,
					...was,
					version: row.version,
					open: false,
					startedAt: row.updatedAt,
					savedAt: row.updatedAt
				})
				.returning();
		const at = new Date();
		const version = row.version + 1;
		await tx
			.update(notes)
			.set({ ...now, state, version, updatedAt: at })
			.where(eq(notes.id, id));
		const entry = { ...now, version, open: !input.keep, savedAt: at };
		const joins = last?.open && !input.apart && at.getTime() - last.startedAt.getTime() < ENTRY_MS;
		if (joins) {
			const known = [last!.actorId, ...last!.alsoIds];
			const alsoIds = known.includes(viewer.id) ? last!.alsoIds : [...last!.alsoIds, viewer.id];
			await tx
				.update(versions)
				.set({ ...entry, alsoIds })
				.where(eq(versions.id, last!.id));
		} else {
			await tx
				.insert(versions)
				.values({ ...entry, id: randomUUID(), noteId: id, actorId: viewer.id, startedAt: at });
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
		return { version, title: now.title };
	});
}

/**
 * A note's history, newest first. Only its owner may see it: it can hold what they took out before
 * they shared the note.
 */
export async function noteHistory(
	db: AppDb,
	viewer: Viewer,
	id: string
): Promise<NoteVersionItem[]> {
	if ((await noteAccess(db, viewer, id))?.access !== 'owner') throw gone();
	const rows = await db
		.select({
			version: versions.version,
			title: versions.title,
			savedAt: versions.savedAt,
			actorId: versions.actorId,
			alsoIds: versions.alsoIds
		})
		.from(versions)
		.where(eq(versions.noteId, id))
		.orderBy(desc(versions.version));
	const writers = (r: (typeof rows)[number]) => [r.actorId, ...r.alsoIds].filter((x) => x !== null);
	const ids = [...new Set(rows.flatMap(writers))];
	const users = ids.length
		? await db
				.select({ id: schema.user.id, name: schema.user.username })
				.from(schema.user)
				.where(inArray(schema.user.id, ids))
		: [];
	const names = new Map(users.map((u) => [u.id, u.name ?? '']));
	return rows.map((r) => ({
		version: r.version,
		title: r.title,
		savedAt: r.savedAt.toISOString(),
		by: writers(r).some((w) => w !== viewer.id)
			? writers(r).map((w) => (w === viewer.id ? 'you' : (names.get(w) ?? 'someone')))
			: []
	}));
}

/** One entry of it. */
export async function noteVersion(
	db: AppDb,
	viewer: Viewer,
	id: string,
	version: number
): Promise<{ title: string; body: string }> {
	if ((await noteAccess(db, viewer, id))?.access !== 'owner') throw gone();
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

const inFolder = (viewer: Pick<Viewer, 'id'>, folderId: string | null) =>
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
		if (!(await lockOwn(tx, viewer, id))) throw gone();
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

/** All folders of a user, in order. Moving, adding and deleting folders wait here for each other. */
const lockFolders = (tx: AppDb, viewer: Viewer) =>
	tx
		.select({ id: folders.id, parentId: folders.parentId })
		.from(folders)
		.where(eq(folders.ownerId, viewer.id))
		.orderBy(asc(folders.position), asc(folders.createdAt), asc(folders.id))
		.for('update');
type Tree = Awaited<ReturnType<typeof lockFolders>>;

function requireIn(all: Tree, id: string) {
	if (!all.some((f) => f.id === id)) throw new NoteError('That folder is no longer there.', 404);
}
function requireDepth(depth: number) {
	if (depth > MAX_FOLDER_DEPTH)
		throw new NoteError(`Folders can be ${MAX_FOLDER_DEPTH} deep. Put it further up.`);
}

/** Make a folder, last in another one or at the top. */
export async function createFolder(
	db: AppDb,
	viewer: Viewer,
	name: string,
	parentId: string | null = null
): Promise<string> {
	return db.transaction(async (tx) => {
		const all = await lockFolders(tx, viewer);
		if (all.length >= MAX_FOLDERS) throw new NoteError(`You can have ${MAX_FOLDERS} folders.`);
		if (parentId !== null) requireIn(all, parentId);
		requireDepth(folderPath(all, parentId).length + 1);
		const { position } = await nextFolder(tx, viewer.id);
		const id = randomUUID();
		await tx
			.insert(folders)
			.values({ id, ownerId: viewer.id, name: folderName(name), parentId, position });
		return id;
	});
}

export async function renameFolder(db: AppDb, viewer: Viewer, id: string, name: string) {
	const [row] = await db
		.update(folders)
		.set({ name: folderName(name) })
		.where(and(eq(folders.ownerId, viewer.id), eq(folders.id, id)))
		.returning({ id: folders.id });
	if (!row) throw new NoteError('That folder is no longer there.', 404);
}

/** Put a folder in another one (null: at the top), before another folder there or last. */
export async function moveFolder(
	db: AppDb,
	viewer: Viewer,
	id: string,
	to: { parentId: string | null; before: string | null }
) {
	await db.transaction(async (tx) => {
		const all = await lockFolders(tx, viewer);
		requireIn(all, id);
		if (to.parentId !== null) requireIn(all, to.parentId);
		const inside = folderAndInside(all, id);
		if (to.parentId !== null && inside.has(to.parentId))
			throw new NoteError('A folder cannot go inside itself.');
		const above = folderPath(all, to.parentId).length;
		const own = folderPath(all, id).length - 1;
		if (all.find((f) => f.id === id)!.parentId !== to.parentId)
			requireDepth(above + Math.max(...[...inside].map((x) => folderPath(all, x).length)) - own);
		const order = placed(
			all.filter((f) => f.parentId === to.parentId).map((f) => f.id),
			id,
			to.before
		);
		for (const [i, folder] of order.entries())
			await tx
				.update(folders)
				.set({ position: i + 1, ...(folder === id ? { parentId: to.parentId } : {}) })
				.where(eq(folders.id, folder));
	});
}

/** Delete a folder and those inside it, and put their notes in the trash. */
export async function deleteFolder(db: AppDb, viewer: Viewer, id: string) {
	await db.transaction(async (tx) => {
		const all = await lockFolders(tx, viewer);
		requireIn(all, id);
		await tx
			.update(notes)
			.set({ deletedAt: new Date() })
			.where(and(inArray(notes.folderId, [...folderAndInside(all, id)]), isNull(notes.deletedAt)));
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
