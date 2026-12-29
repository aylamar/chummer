// SPDX-License-Identifier: GPL-3.0-or-later
// Who has which note open, and telling them about each change. This is in memory: the app runs as one
// process. Browsers listen through server-sent events, which pass any proxy that passes the pages.
import type { NoteCursor, NoteEvent, NotePeer } from '#lib/notes.ts';

interface Listener {
	noteId: string;
	userId: string;
	peer: NotePeer;
	send: (event: NoteEvent) => void;
	/** Look again whether they may still read it, and what else they may do. */
	recheck: () => void;
	close: () => void;
}

const open = new Map<string, Set<Listener>>();
const on = (noteId: string) => [...(open.get(noteId) ?? [])];

/** Most open copies of notes of one person; the oldest is closed for another. */
export const MAX_OPEN = 30;

/** Add someone who opened a note. Returns the function that takes them away again. */
export function listen(listener: Listener): () => void {
	const mine = [...open.values()]
		.flatMap((s) => [...s])
		.filter((l) => l.userId === listener.userId);
	// A browser that connects again may do so before its old connection is found dead.
	for (const l of mine)
		if (l.noteId === listener.noteId && l.peer.client === listener.peer.client) l.close();
	if (mine.length >= MAX_OPEN) mine[0].close();
	const set = open.get(listener.noteId) ?? new Set();
	open.set(listener.noteId, set.add(listener));
	tell(listener.noteId, { type: 'peer', peer: listener.peer }, listener.peer.client);
	return () => {
		if (!set.delete(listener)) return;
		if (!set.size && open.get(listener.noteId) === set) open.delete(listener.noteId);
		tell(listener.noteId, { type: 'gone', client: listener.peer.client });
	};
}

/** Everyone else who has the note open. */
export const peersOf = (noteId: string, client: number): NotePeer[] =>
	on(noteId)
		.map((l) => l.peer)
		.filter((p) => p.client !== client);

/** Tell everyone who has the note open, except the copy it came from. */
export function tell(noteId: string, event: NoteEvent, from?: number) {
	for (const l of on(noteId)) if (l.peer.client !== from) l.send(event);
}

/** Show the others where someone's caret is. Only for a copy that they have open themselves. */
export function moveCursor(
	noteId: string,
	userId: string,
	client: number,
	cursor: NoteCursor | null
) {
	const l = on(noteId).find((x) => x.userId === userId && x.peer.client === client);
	if (!l) return;
	l.peer = { ...l.peer, cursor };
	tell(noteId, { type: 'peer', peer: l.peer }, client);
}

/** Something changed about who may open notes: everyone who has one open is looked at again. */
export function recheckNotes() {
	for (const set of open.values()) for (const l of set) l.recheck();
}

/** End all connections, so that the server can stop. */
export function closeNotes() {
	for (const set of [...open.values()]) for (const l of [...set]) l.close();
}
