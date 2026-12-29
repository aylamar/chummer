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

export interface NoteItem {
	id: string;
	title: string;
	folderId: string | null;
	updatedAt: Date;
}

export interface NoteFolder {
	id: string;
	name: string;
	/** The character whose sheet shows it. */
	characterId: string | null;
	notes: NoteItem[];
}

export interface NoteContent {
	id: string;
	title: string;
	body: string;
	version: number;
}

/** An entry in a note's history. */
export interface NoteVersionItem {
	version: number;
	title: string;
	savedAt: string;
}
