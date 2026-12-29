// SPDX-License-Identifier: GPL-3.0-or-later
// What the notes pages and the server both know about notes.

/** Longest title of a note or name of a folder. */
export const MAX_NOTE_TITLE = 200;
/** Most characters in a note. */
export const MAX_NOTE_LENGTH = 200_000;
/** Most folders inside one another. */
export const MAX_FOLDER_DEPTH = 10;
/** How long the trash keeps a note. */
export const TRASH_DAYS = 30;

/** A title that is not blank: untitled notes are still listed. */
export const noteTitle = (title: string) =>
	title.replace(/\s+/g, ' ').trim().slice(0, MAX_NOTE_TITLE) || 'Untitled';

/** What someone may do with a note. Only its owner can share, move or delete it. */
export type NoteAccess = 'owner' | 'write' | 'read';
/** How a note or folder is shared with someone. */
export type ShareLevel = 'none' | 'read' | 'write';

export interface NoteItem {
	id: string;
	title: string;
	folderId: string | null;
	updatedAt: Date;
	/** Whether it is shared by itself, not with its folder. */
	shared: boolean;
}

export interface NoteFolder {
	id: string;
	name: string;
	/** The character whose sheet shows it. */
	characterId: string | null;
	/** The folder it is in; null at the top. */
	parentId: string | null;
	/** Whether it is shared by itself, not with the folder it is in. */
	shared: boolean;
	notes: NoteItem[];
}

type InTree = { id: string; parentId: string | null };

/** The ids of a folder and all folders inside it. */
export function folderAndInside(folders: readonly InTree[], id: string): Set<string> {
	const ids = new Set([id]);
	// Going through a set visits what is added on the way too.
	for (const at of ids) for (const f of folders) if (f.parentId === at) ids.add(f.id);
	return ids;
}

/** A folder and those it is in, from the top down. */
export function folderPath<T extends InTree>(folders: readonly T[], id: string | null): T[] {
	const path: T[] = [];
	const find = (x: string | null) => folders.find((f) => f.id === x);
	for (let at = find(id); at; at = find(at.parentId)) path.unshift(at);
	return path;
}

/** Notes that someone else shares, from one of their folders or by themselves. */
export interface SharedNotes {
	owner: string;
	/**
	 * The folder, when it is shared or a folder around it is. Those who can write may add notes to it.
	 * The parent is null when that is not shared.
	 */
	folder: { id: string; name: string; canWrite: boolean; parentId: string | null } | null;
	notes: { id: string; title: string }[];
}

export interface NoteContent {
	id: string;
	title: string;
	body: string;
	/** The Yjs document of title and body, in base64. */
	state: string;
	access: NoteAccess;
	/** Whose note it is, when it is someone else's. */
	owner: string | null;
}

/** An entry in a note's history. */
export interface NoteVersionItem {
	version: number;
	title: string;
	savedAt: string;
	/** Who wrote, when it was not only the owner. */
	by: string[];
}

/** The people a note or folder can be shared with, by campaign, and how it is now. */
export interface ShareOptions {
	campaigns: {
		id: string;
		name: string;
		everyone: ShareLevel;
		people: { id: string; name: string; gm: boolean; characters: string[]; level: ShareLevel }[];
	}[];
	/** The name of the closest folder it is in that is shared, and it with it. */
	folder: string | null;
}

/** Where someone's caret and selection are, as Yjs relative positions. */
export interface NoteCursor {
	anchor: unknown;
	head: unknown;
}

/** Someone else who has the note open. */
export interface NotePeer {
	/** The number of their copy of the document. */
	client: number;
	name: string;
	cursor: NoteCursor | null;
}

/** What the server sends to everyone who has a note open. */
export type NoteEvent =
	| { type: 'sync'; state: string; access: NoteAccess; peers: NotePeer[] }
	| { type: 'update'; update: string }
	| { type: 'peer'; peer: NotePeer }
	| { type: 'gone'; client: number }
	/** The note is in the trash, or not shared with the reader any more. */
	| { type: 'closed' };

/** The parts of the shared document. */
export const NOTE_BODY = 'body';
export const NOTE_META = 'note';

export function toBase64(bytes: Uint8Array): string {
	let s = '';
	for (let i = 0; i < bytes.length; i += 0x8000)
		s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(s);
}
export const fromBase64 = (s: string): Uint8Array<ArrayBuffer> =>
	Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
