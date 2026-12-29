// SPDX-License-Identifier: GPL-3.0-or-later
// Saves a note while it is written: a moment after the typing stops, and at least every few seconds.
// Saves go one after another. One that fails is tried again, also after the note was closed.
import { noteTitle, type NoteContent } from '#lib/notes.ts';

/** How long typing has to pause before a save, and the longest that a change waits for one. */
export const PAUSE_MS = 1_000;
export const LONGEST_WAIT_MS = 5_000;
const RETRY_MS = 4_000;
const MAX_RETRY_MS = 60_000;
/** Browsers finish requests this small for a page that is being closed. */
const KEEPALIVE_CHARS = 15_000;

type Text = Pick<NoteContent, 'title' | 'body'>;

export class NoteSaver {
	readonly id: string;
	title = $state('');
	body = $state('');
	/** The text as it was last saved. */
	private saved = $state.raw<Text>({ title: '', body: '' });
	version = 0;
	busy = $state(false);
	/** Why the latest change was not saved, or ''. */
	problem = $state('');
	/** The note as it was saved elsewhere meanwhile. Nothing is saved until one of the two is chosen. */
	conflict = $state.raw<NoteContent | null>(null);
	readonly dirty = $derived(this.title !== this.saved.title || this.body !== this.saved.body);
	/** Called after a save that changed the title. */
	onrenamed: (() => void) | undefined;

	/** Text sent in a request that was not answered: it may have been saved. */
	private unanswered: Text | undefined;
	private queue: Promise<unknown> = Promise.resolve();
	private timer: ReturnType<typeof setTimeout> | undefined;
	private waitingSince: number | undefined;
	private retry = RETRY_MS;

	constructor(note: NoteContent) {
		this.id = note.id;
		this.take(note);
	}

	/** Show a note as it is on the server. */
	private take({ title, body, version }: NoteContent) {
		this.title = title;
		this.body = body;
		this.saved = { title, body };
		this.version = version;
		this.conflict = null;
		this.problem = '';
		this.unanswered = undefined;
	}

	/** Call after each change to the text. */
	changed() {
		if (this.conflict) return;
		const now = Date.now();
		this.waitingSince ??= now;
		this.later(Math.max(0, Math.min(PAUSE_MS, this.waitingSince + LONGEST_WAIT_MS - now)));
	}

	private later(ms: number) {
		clearTimeout(this.timer);
		this.timer = setTimeout(() => void this.save(), ms);
	}

	/** Save now. With `keep`, as an entry of its own in the history. Resolves to whether it is saved. */
	save(options: { keep?: boolean; apart?: boolean } = {}): Promise<boolean> {
		clearTimeout(this.timer);
		const run = this.queue.then(() => this.send(options));
		this.queue = run;
		return run;
	}

	private async send(options: { keep?: boolean; apart?: boolean }): Promise<boolean> {
		if (this.conflict) return false;
		if (!this.dirty && !options.keep) return true;
		const text: Text = { title: this.title, body: this.body };
		this.waitingSince = undefined;
		this.busy = true;
		try {
			const res = await fetch(`/api/notes/${this.id}`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ ...text, version: this.version, ...options }),
				keepalive: text.body.length < KEEPALIVE_CHARS
			});
			const answer = (await res.json()) as {
				version?: number;
				message?: string;
				conflict?: NoteContent;
			};
			if (answer.conflict) {
				const { conflict } = answer;
				const lost = this.unanswered;
				if (lost && noteTitle(lost.title) === conflict.title && lost.body === conflict.body) {
					// It was this one's own save, whose answer got lost.
					this.version = conflict.version;
					this.saved = lost;
					this.unanswered = undefined;
					return await this.send(options);
				}
				this.conflict = conflict;
				this.problem = '';
				return false;
			}
			if (!res.ok || answer.version === undefined) {
				this.problem = answer.message ?? 'Not saved. Reload the page and try again.';
				return false;
			}
			const renamed = noteTitle(text.title) !== noteTitle(this.saved.title);
			this.version = answer.version;
			this.saved = text;
			this.unanswered = undefined;
			this.problem = '';
			this.retry = RETRY_MS;
			if (renamed) this.onrenamed?.();
			return true;
		} catch {
			this.unanswered = text;
			this.problem = 'Not saved. Trying again.';
			this.later(this.retry);
			this.retry = Math.min(this.retry * 2, MAX_RETRY_MS);
			return false;
		} finally {
			this.busy = false;
		}
	}

	/** Settle a conflict: go on with what was saved elsewhere, or with what is written here. */
	async choose(which: 'theirs' | 'mine') {
		const theirs = this.conflict;
		if (!theirs) return;
		if (which === 'theirs') return this.take(theirs);
		this.version = theirs.version;
		this.saved = { title: theirs.title, body: theirs.body };
		this.conflict = null;
		await this.save({ apart: true });
	}

	/** Put an earlier version back. What the note was until now stays in the history. */
	async restore(text: Text) {
		if (!(await this.save())) return false;
		this.title = text.title;
		this.body = text.body;
		return this.save({ apart: true, keep: true });
	}

	/** Load what was saved elsewhere, unless something is being written here. */
	async refresh() {
		const idle = () => !this.dirty && !this.busy && !this.conflict;
		if (!idle()) return;
		try {
			const res = await fetch(`/api/notes/${this.id}`);
			if (!res.ok) return;
			const note = (await res.json()) as NoteContent;
			if (idle() && note.version > this.version) this.take(note);
		} catch {
			// Offline: the next save says so.
		}
	}
}

// eslint-disable-next-line svelte/prefer-svelte-reactivity -- nothing on the page shows the list
const opened = new Map<string, NoteSaver>();

/**
 * The saver of a note that is opened. One from before is used again when it has text that is not
 * saved yet, or has saved since the note was loaded. In the browser only.
 */
export function openNote(note: NoteContent): NoteSaver {
	const before = opened.get(note.id);
	if (before && (before.dirty || before.busy || before.version >= note.version)) return before;
	const saver = new NoteSaver(note);
	opened.set(note.id, saver);
	return saver;
}

/** Whether closing the page would lose something. */
export const anyUnsaved = () => [...opened.values()].some((s) => s.dirty);
