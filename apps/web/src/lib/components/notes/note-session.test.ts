// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { fromBase64, toBase64, type NoteContent, type NoteEvent } from '#lib/notes.ts';
import { anyUnsaved, NoteSession, openNote, PAUSE_MS, TOGETHER_MS } from './note-session.svelte.ts';

/** A server with one note. */
let server: Y.Doc;
let mode: 'ok' | 'down' | 'lost' | 'full' | 'gone' = 'ok';
const posts: { client: number; update?: string; cursor?: unknown; keep?: true; apart?: true }[] =
	[];
const answer = (status: number, body: object) => new Response(JSON.stringify(body), { status });
const note = (id = 'n'): NoteContent => ({
	id,
	title: server.getMap<string>('note').get('title')!,
	body: '',
	state: toBase64(Y.encodeStateAsUpdate(server)),
	access: 'owner',
	owner: null
});
const text = () => server.getText('body').toJSON();
const request = vi.fn((_url: string, init?: RequestInit) => {
	if (mode === 'down') return Promise.reject(new TypeError('offline'));
	if (mode === 'gone') return Promise.resolve(answer(404, { message: 'Gone.' }));
	if (!init) return Promise.resolve(answer(200, note()));
	const sent = JSON.parse(init.body as string) as (typeof posts)[number];
	posts.push(sent);
	if (mode === 'full') return Promise.resolve(answer(400, { message: 'Full.' }));
	if (sent.update) Y.applyUpdate(server, fromBase64(sent.update));
	if (mode === 'lost') return Promise.reject(new TypeError('cut off'));
	return Promise.resolve(answer(200, {}));
});
class Source {
	static CLOSED = 2;
	static last: Source;
	readyState = 1;
	onmessage?: (e: { data: string }) => void;
	onerror?: () => void;
	close = vi.fn();
	constructor(readonly url: string) {
		Source.last = this;
	}
	send = (event: NoteEvent) => this.onmessage?.({ data: JSON.stringify(event) });
}

let s: NoteSession;
beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal('fetch', request);
	vi.stubGlobal('EventSource', Source);
	mode = 'ok';
	posts.length = 0;
	server = new Y.Doc();
	server.getMap('note').set('title', 'Run');
	s = new NoteSession(note());
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it('saves once the typing stops, and during long typing', async () => {
	s.rewrite('a');
	await vi.advanceTimersByTimeAsync(PAUSE_MS / 2);
	s.rewrite('ab');
	await vi.advanceTimersByTimeAsync(PAUSE_MS / 2);
	expect([posts.length, s.dirty]).toEqual([0, true]);
	await vi.advanceTimersByTimeAsync(PAUSE_MS / 2);
	expect([text(), s.dirty, posts.length]).toEqual(['ab', false, 1]);
	expect(await s.save()).toBe(true);
	expect(posts).toHaveLength(1);
	await s.save({ keep: true });
	expect(posts[1]).toEqual({ client: s.doc.clientID, keep: true });
	for (let i = 0; i < 12; i++) {
		s.rewrite('x'.repeat(i + 1));
		await vi.advanceTimersByTimeAsync(500);
	}
	expect(posts).toHaveLength(3);
});

it('says that the title changed once it is saved, not while it is only here', async () => {
	s.onrenamed = vi.fn();
	s.connect();
	s.rename('Heist');
	Source.last.send({ type: 'sync', state: note().state, access: 'owner', peers: [] });
	expect(s.onrenamed).not.toHaveBeenCalled();
	await s.save();
	expect(s.onrenamed).toHaveBeenCalledTimes(1);
});

it('says when the title changed, here or elsewhere', async () => {
	s.onrenamed = vi.fn();
	s.rewrite('a');
	await s.save();
	expect(s.onrenamed).not.toHaveBeenCalled();
	s.rename('Heist');
	s.rename('Heist');
	await s.save();
	expect(s.onrenamed).toHaveBeenCalledTimes(1);
	server.getMap('note').set('title', 'Theirs');
	s.take(note());
	expect([s.title, vi.mocked(s.onrenamed).mock.calls.length]).toEqual(['Theirs', 2]);
});

it('tries again until the server answers, and sending twice does no harm', async () => {
	mode = 'down';
	s.rewrite('a');
	await vi.advanceTimersByTimeAsync(PAUSE_MS);
	expect(s.problem).toContain('Trying again');
	mode = 'lost';
	await vi.advanceTimersByTimeAsync(5_000);
	expect([text(), s.dirty]).toEqual(['a', true]);
	s.rewrite('ab');
	mode = 'ok';
	await vi.advanceTimersByTimeAsync(60_000);
	expect([text(), s.problem, s.dirty]).toEqual(['ab', '', false]);
});

it('shows why the server refused', async () => {
	mode = 'full';
	s.rewrite('a');
	expect(await s.save()).toBe(false);
	expect([s.problem, s.dirty]).toEqual(['Full.', true]);
});

it('merges what is typed here with what others type', async () => {
	s.rewrite('one two');
	await s.save();
	s.connect();
	s.connect();
	const source = Source.last;
	expect(source.url).toBe(`/api/notes/n/live?client=${s.doc.clientID}`);
	source.send({
		type: 'sync',
		state: note().state,
		access: 'write',
		peers: [{ client: 7, name: 'ben', cursor: null }]
	});
	s.rewrite('one two three');
	server.on('update', (u: Uint8Array) => source.send({ type: 'update', update: toBase64(u) }));
	server.getText('body').insert(0, 'zero ');
	expect(s.body).toBe('zero one two three');
	await vi.advanceTimersByTimeAsync(TOGETHER_MS);
	expect(text()).toBe('zero one two three');
});

it('puts an earlier version back', async () => {
	s.rewrite('new\r\ntext');
	expect(await s.restore({ title: 'Old', body: 'old' })).toBe(true);
	expect(text()).toBe('old');
	expect(posts[0].apart).toBeUndefined();
	expect(posts[1]).toMatchObject({ apart: true, keep: true });
	mode = 'down';
	s.rewrite('x');
	expect(await s.restore({ title: 'Old', body: 'old' })).toBe(false);
	expect(s.body).toBe('x');
});

it('shows who else is there and where, and tells them the same', async () => {
	s.connect();
	const changes = vi.fn();
	s.carets.on('change', changes);
	const cursor = Y.relativePositionToJSON(
		Y.createRelativePositionFromTypeIndex(s.text, 0)
	) as object;
	s.moveCursor({ anchor: cursor, head: cursor });
	await vi.advanceTimersByTimeAsync(PAUSE_MS);
	expect(posts).toHaveLength(0);
	Source.last.send({
		type: 'peer',
		peer: { client: 7, name: 'ben', cursor: { anchor: cursor, head: cursor } }
	});
	await vi.advanceTimersByTimeAsync(TOGETHER_MS);
	expect(posts).toEqual([{ client: s.doc.clientID, cursor: { anchor: cursor, head: cursor } }]);
	expect(s.carets.getStates().get(7)).toMatchObject({ user: { name: 'ben' } });
	expect(s.carets.getStates().get(7)!.cursor!.anchor).toHaveProperty('item', null);
	expect(s.carets.getLocalState()).toBeNull();
	Source.last.send({
		type: 'peer',
		peer: { client: 7, name: 'ben', cursor: { anchor: null, head: null } }
	});
	expect(s.carets.getStates().get(7)!.cursor).toBeUndefined();
	s.moveCursor({ anchor: cursor, head: cursor });
	s.moveCursor(null);
	await vi.advanceTimersByTimeAsync(TOGETHER_MS);
	expect(posts.at(-1)).toMatchObject({ cursor: null });
	Source.last.send({ type: 'gone', client: 7 });
	expect(s.peers).toEqual([]);
	expect(changes.mock.lastCall![0]).toMatchObject({ updated: [7] });
	s.carets.off('change', changes);
	s.disconnect();
	expect(Source.last.close).toHaveBeenCalled();
});

it('stops when the note is taken away', async () => {
	s.connect();
	Source.last.send({ type: 'sync', state: note().state, access: 'read', peers: [] });
	s.rewrite('x');
	s.rename('x');
	expect([s.body, s.title, s.canWrite]).toEqual(['', 'Run', false]);
	// Cut off for a moment, the browser connects again by itself.
	Source.last.onerror!();
	expect(s.closed).toBe(false);
	Source.last.readyState = 2;
	Source.last.onerror!();
	await vi.advanceTimersByTimeAsync(0);
	expect(s.closed).toBe(false);
	s.connect();
	mode = 'gone';
	Source.last.readyState = 2;
	Source.last.onerror!();
	await vi.advanceTimersByTimeAsync(0);
	expect(s.closed).toBe(true);
	const before = Source.last;
	s.connect();
	expect(Source.last).toBe(before);
});

it('goes on with text that was not saved when the note is opened again', async () => {
	s = openNote(note('open'));
	expect(anyUnsaved()).toBe(false);
	s.rewrite('a');
	expect(anyUnsaved()).toBe(true);
	server.getText('body').insert(0, 'b');
	expect(openNote(note('open'))).toBe(s);
	expect(s.body).toHaveLength(2);
	await s.save();
	expect(text()).toBe(s.body);
	s.receive({ type: 'closed' });
	expect(openNote(note('open'))).not.toBe(s);
});
