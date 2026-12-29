// SPDX-License-Identifier: GPL-3.0-or-later
// What the notes pages and the server both know about notes.

/** Longest title of a note or name of a folder. */
export const MAX_NOTE_TITLE = 200;
/** Most characters in a note. */
export const MAX_NOTE_LENGTH = 200_000;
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
	shared: boolean;
	notes: NoteItem[];
}

/** Notes that someone else shares, from one of their folders or by themselves. */
export interface SharedNotes {
	owner: string;
	/** The folder, when the whole folder is shared. Those who can write may add notes to it. */
	folder: { id: string; name: string; canWrite: boolean } | null;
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
	/** For a note: the name of its folder, when that is shared. */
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
