// SPDX-License-Identifier: GPL-3.0-or-later
// An open note: a copy of its shared document that takes in what others type and sends what is typed
// here. Copies merge whatever the order, so a change that could not be sent waits and is sent later,
// also after the note was closed.
import * as Y from 'yjs';
import {
	fromBase64,
	NOTE_BODY,
	NOTE_META,
	noteTitle,
	toBase64,
	type NoteAccess,
	type NoteContent,
	type NoteCursor,
	type NoteEvent,
	type NotePeer
} from '#lib/notes.ts';

/** How long typing has to pause before a save, and the longest that a change waits for one. */
export const PAUSE_MS = 1_000;
export const LONGEST_WAIT_MS = 5_000;
/** How long a change waits while someone else has the note open too. */
export const TOGETHER_MS = 250;
const RETRY_MS = 4_000;
const MAX_RETRY_MS = 60_000;
/** Browsers finish requests this small for a page that is being closed. */
const KEEPALIVE_CHARS = 50_000;

const COLORS = ['#7c3aed', '#0e7490', '#be185d', '#15803d', '#b45309', '#1d4ed8'];
const colorOf = (name: string) =>
	COLORS[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % COLORS.length];

interface PeerState {
	user: { name: string; color: string; colorLight: string };
	cursor?: { anchor: Y.RelativePosition; head: Y.RelativePosition };
}
type Changed = { added: number[]; updated: number[]; removed: number[] };

/**
 * Where the others' carets are, as the editor (y-codemirror.next) reads it. This is the part it uses of
 * y-protocols' Awareness, which has everyone say for themselves who they are. Here the server does.
 */
class Carets {
	private states = new Map<number, PeerState>();
	private listeners = new Set<(change: Changed) => void>();
	constructor(readonly doc: Y.Doc) {}
	getStates = () => this.states;
	getLocalState = () => null;
	on(_event: 'change', f: (change: Changed) => void) {
		this.listeners.add(f);
	}
	off(_event: 'change', f: (change: Changed) => void) {
		this.listeners.delete(f);
	}
	show(peers: NotePeer[]) {
		const updated = [...new Set([...this.states.keys(), ...peers.map((p) => p.client)])];
		this.states = new Map(
			peers.map(({ client, name, cursor }) => {
				const color = colorOf(name);
				const at = place(cursor);
				const user = { name, color, colorLight: `${color}40` };
				return [client, { user, ...(at ? { cursor: at } : {}) }];
			})
		);
		if (updated.length) for (const f of this.listeners) f({ added: [], updated, removed: [] });
	}
}

/** A place in the document, unless what the other copy sent is none. */
function place(cursor: NoteCursor | null): PeerState['cursor'] {
	if (!cursor) return undefined;
	try {
		return {
			anchor: Y.createRelativePositionFromJSON(cursor.anchor),
			head: Y.createRelativePositionFromJSON(cursor.head)
		};
	} catch {
		return undefined;
	}
}

/** Marks changes to the document that came from the server. */
const REMOTE = 'remote';

export class NoteSession {
	readonly id: string;
	readonly doc = new Y.Doc();
	readonly text = this.doc.getText(NOTE_BODY);
	private readonly meta = this.doc.getMap<string>(NOTE_META);
	/** Where the others' carets are, for the editor. */
	readonly carets = new Carets(this.doc);
	readonly undo = new Y.UndoManager(this.text, { captureTimeout: 500 });

	/** The document's title and text, for the page. */
	title = $state('');
	body = $state('');
	access = $state<NoteAccess>('read');
	readonly owner: string | null;
	/** It went to the trash, or is not shared with the reader any more. */
	closed = $state(false);
	peers = $state.raw<NotePeer[]>([]);
	busy = $state(false);
	/** Why the latest change was not saved, or ''. */
	problem = $state('');
	/** Changes that the server has not confirmed yet. */
	private pending = $state.raw<Uint8Array[]>([]);
	readonly dirty = $derived(this.pending.length > 0);
	readonly canWrite = $derived(this.access !== 'read' && !this.closed);
	/** Called after the title changed, here or elsewhere, and was saved. */
	onrenamed: (() => void) | undefined;

	private listedTitle = '';
	private cursor: NoteCursor | null = null;
	private cursorMoved = false;
	private source: EventSource | undefined;
	private queue: Promise<unknown> = Promise.resolve();
	private timer: ReturnType<typeof setTimeout> | undefined;
	private waitingSince: number | undefined;
	private retry = RETRY_MS;

	constructor(note: NoteContent) {
		this.id = note.id;
		this.owner = note.owner;
		this.access = note.access;
		this.listedTitle = note.title;
		this.doc.on('update', (update: Uint8Array, origin: unknown) => {
			this.title = this.meta.get('title') ?? '';
			// eslint-disable-next-line @typescript-eslint/no-base-to-string -- a Y.Text's string is its text
			this.body = this.text.toString();
			if (origin === REMOTE) return;
			this.pending = [...this.pending, update];
			this.changed();
		});
		this.take(note);
	}

	/** Merge a note as the server has it. */
	take(note: Pick<NoteContent, 'state' | 'access'>) {
		Y.applyUpdate(this.doc, fromBase64(note.state), REMOTE);
		this.access = note.access;
		this.renamed();
	}

	private renamed() {
		// A title typed here counts once the server has it: until then a list would show the old one.
		if (this.pending.length) return;
		const title = noteTitle(this.title);
		if (title === this.listedTitle) return;
		this.listedTitle = title;
		this.onrenamed?.();
	}

	rename(title: string) {
		if (this.canWrite && title !== this.title) this.meta.set('title', title);
	}

	/** Change the text to this one, leaving the parts that stay the same to who else is writing. */
	rewrite(text: string) {
		const body = text.replace(/\r\n?/g, '\n');
		const now = this.body;
		if (!this.canWrite || now === body) return;
		let start = 0;
		const shorter = Math.min(now.length, body.length);
		while (start < shorter && now[start] === body[start]) start++;
		let end = 0;
		while (end < shorter - start && now.at(-1 - end) === body.at(-1 - end)) end++;
		this.doc.transact(() => {
			this.text.delete(start, now.length - start - end);
			this.text.insert(start, body.slice(start, body.length - end));
		});
	}

	// ---------------------------------------------------------------- sending

	private changed() {
		const now = Date.now();
		this.waitingSince ??= now;
		const [pause, longest] = this.peers.length
			? [TOGETHER_MS, TOGETHER_MS]
			: [PAUSE_MS, LONGEST_WAIT_MS];
		this.later(Math.max(0, Math.min(pause, this.waitingSince + longest - now)));
	}

	private later(ms: number) {
		clearTimeout(this.timer);
		this.timer = setTimeout(() => void this.save(), ms);
	}

	/** Tell the others where the caret is. */
	moveCursor(cursor: NoteCursor | null) {
		if (JSON.stringify(cursor) === JSON.stringify(this.cursor)) return;
		this.cursor = cursor;
		this.cursorMoved = true;
		if (this.peers.length && !this.waitingSince) this.changed();
	}

	/** Save now. With `keep`, as an entry of its own in the history. Resolves to whether it is saved. */
	save(options: { keep?: boolean; apart?: boolean } = {}): Promise<boolean> {
		clearTimeout(this.timer);
		const run = this.queue.then(() => this.send(options));
		this.queue = run;
		return run;
	}

	private async send(options: { keep?: boolean; apart?: boolean }): Promise<boolean> {
		this.waitingSince = undefined;
		const sent = this.pending;
		const withCursor = this.cursorMoved && this.peers.length > 0;
		if (!sent.length && !options.keep && !withCursor) return true;
		if (sent.length && !this.canWrite) return false;
		// Moving the caret alone is not saving anything.
		const saves = sent.length > 0 || !!options.keep;
		if (saves) this.busy = true;
		this.cursorMoved = false;
		try {
			const body = JSON.stringify({
				client: this.doc.clientID,
				...(sent.length ? { update: toBase64(Y.mergeUpdates(sent)) } : {}),
				...(withCursor ? { cursor: this.cursor } : {}),
				...options
			});
			const res = await fetch(`/api/notes/${this.id}`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body,
				keepalive: body.length < KEEPALIVE_CHARS
			});
			const answer = (await res.json()) as { message?: string };
			if (!res.ok) {
				if (saves) this.problem = answer.message ?? 'Not saved. Reload the page and try again.';
				return false;
			}
			// What was typed in the meantime is behind what was sent.
			this.pending = this.pending.slice(sent.length);
			if (saves) this.problem = '';
			this.retry = RETRY_MS;
			this.renamed();
			return true;
		} catch {
			if (!saves) return false;
			this.problem = 'Not saved. Trying again.';
			this.later(this.retry);
			this.retry = Math.min(this.retry * 2, MAX_RETRY_MS);
			return false;
		} finally {
			if (saves) this.busy = false;
		}
	}

	/** Put an earlier version back. What the note was until now stays in the history. */
	async restore(text: Pick<NoteContent, 'title' | 'body'>): Promise<boolean> {
		if (!(await this.save())) return false;
		this.doc.transact(() => {
			this.rename(text.title);
			this.rewrite(text.body);
		});
		return this.save({ apart: true, keep: true });
	}

	// ---------------------------------------------------------------- receiving

	/** Follow what others do with the note. The browser connects again by itself when it is cut off. */
	connect() {
		if (this.source || this.closed) return;
		const source = new EventSource(`/api/notes/${this.id}/live?client=${this.doc.clientID}`);
		this.source = source;
		source.onmessage = (e: MessageEvent<string>) => this.receive(JSON.parse(e.data) as NoteEvent);
		source.onerror = () => {
			this.showPeers([]);
			// The server refused, instead of being away: find out whether the note is gone.
			if (source.readyState !== EventSource.CLOSED || this.source !== source) return;
			this.source = undefined;
			void this.look();
		};
	}

	/** Stop following. A page out of sight does, because browsers allow a site few connections. */
	disconnect() {
		this.source?.close();
		this.source = undefined;
		this.showPeers([]);
	}

	private async look() {
		try {
			const res = await fetch(`/api/notes/${this.id}`);
			if (res.status === 404) this.receive({ type: 'closed' });
			else if (res.ok) this.take((await res.json()) as NoteContent);
		} catch {
			// Offline: the next save says so.
		}
	}

	receive(event: NoteEvent) {
		if (event.type === 'sync') {
			this.take(event);
			this.showPeers(event.peers);
			this.cursorMoved = true;
			if (this.dirty) this.changed();
		} else if (event.type === 'update') {
			Y.applyUpdate(this.doc, fromBase64(event.update), REMOTE);
			this.renamed();
		} else if (event.type === 'peer') {
			const others = this.peers.filter((p) => p.client !== event.peer.client);
			// Someone new has not seen the caret here.
			if (others.length === this.peers.length) {
				this.cursorMoved = true;
				if (this.cursor) this.later(TOGETHER_MS);
			}
			this.showPeers([...others, event.peer]);
		} else if (event.type === 'gone')
			this.showPeers(this.peers.filter((p) => p.client !== event.client));
		else {
			this.closed = true;
			this.disconnect();
			clearTimeout(this.timer);
		}
	}

	private showPeers(peers: NotePeer[]) {
		this.peers = peers;
		this.carets.show(peers);
	}
}

// eslint-disable-next-line svelte/prefer-svelte-reactivity -- nothing on the page shows the list
const opened = new Map<string, NoteSession>();

/** The session of a note that is opened: the one from before, if any. In the browser only. */
export function openNote(note: NoteContent): NoteSession {
	const before = opened.get(note.id);
	if (before && !before.closed) {
		before.take(note);
		return before;
	}
	const session = new NoteSession(note);
	opened.set(note.id, session);
	return session;
}

/** Whether closing the page would lose something. */
export const anyUnsaved = () => [...opened.values()].some((s) => s.dirty && s.canWrite);
