// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { anyUnsaved, NoteSaver, openNote, PAUSE_MS } from './note-saver.svelte.ts';

/** A server with one note. */
const server = {
	title: 'Run',
	body: '',
	version: 1,
	mode: 'ok' as 'ok' | 'down' | 'lost' | 'full'
};
const posts: Record<string, unknown>[] = [];
const answer = (status: number, body: object) => new Response(JSON.stringify(body), { status });
const post = vi.fn((_url: string, init?: RequestInit) => {
	if (server.mode === 'down') return Promise.reject(new TypeError('offline'));
	const { title, body, version } = server;
	if (!init) return Promise.resolve(answer(200, { id: 'n', title, body, version }));
	const sent = JSON.parse(init.body as string) as typeof server;
	posts.push(sent);
	if (server.mode === 'full') return Promise.resolve(answer(400, { message: 'Full.' }));
	if (sent.version !== version)
		return Promise.resolve(answer(409, { conflict: { id: 'n', title, body, version } }));
	Object.assign(server, { title: sent.title, body: sent.body, version: version + 1 });
	if (server.mode === 'lost') return Promise.reject(new TypeError('cut off'));
	return Promise.resolve(answer(200, { version: server.version, title: server.title }));
});

let n = 0;
let note: NoteSaver;
const type = (text: string) => {
	note.body = text;
	note.changed();
};
beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal('fetch', post);
	Object.assign(server, { title: 'Run', body: '', version: 1, mode: 'ok' });
	posts.length = 0;
	note = new NoteSaver({ id: `n${n++}`, title: 'Run', body: '', version: 1 });
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it('saves once the typing stops', async () => {
	type('a');
	await vi.advanceTimersByTimeAsync(PAUSE_MS / 2);
	type('ab');
	await vi.advanceTimersByTimeAsync(PAUSE_MS / 2);
	expect(posts).toHaveLength(0);
	expect(note.dirty).toBe(true);
	await vi.advanceTimersByTimeAsync(PAUSE_MS / 2);
	expect(posts).toMatchObject([{ body: 'ab', version: 1 }]);
	expect([note.dirty, note.version]).toEqual([false, 2]);
	expect(await note.save()).toBe(true);
	expect(posts).toHaveLength(1);
	await note.save({ keep: true });
	expect(posts[1]).toMatchObject({ keep: true });
});

it('saves during long typing too, one save after another', async () => {
	for (let i = 0; i < 14; i++) {
		type('x'.repeat(i + 1));
		await vi.advanceTimersByTimeAsync(500);
	}
	expect(posts.length).toBe(1);
	const both = [note.save(), note.save()];
	expect(await Promise.all(both)).toEqual([true, true]);
	expect(server.body).toBe('x'.repeat(14));
});

it('says when the title changed', async () => {
	note.onrenamed = vi.fn();
	type('a');
	await note.save();
	expect(note.onrenamed).not.toHaveBeenCalled();
	note.title = 'Heist';
	await note.save();
	expect(note.onrenamed).toHaveBeenCalledTimes(1);
});

it('tries again until the server answers', async () => {
	server.mode = 'down';
	type('a');
	await vi.advanceTimersByTimeAsync(PAUSE_MS);
	expect(note.problem).toContain('Trying again');
	await vi.advanceTimersByTimeAsync(5_000);
	server.mode = 'ok';
	await vi.advanceTimersByTimeAsync(60_000);
	expect([server.body, note.problem, note.dirty]).toEqual(['a', '', false]);
});

it('knows its own save when the answer got lost', async () => {
	server.mode = 'lost';
	type('a');
	await note.save();
	server.mode = 'ok';
	type('ab');
	expect(await note.save()).toBe(true);
	expect([server.body, note.conflict]).toEqual(['ab', null]);
});

it('shows why the server refused', async () => {
	server.mode = 'full';
	type('a');
	expect(await note.save()).toBe(false);
	expect([note.problem, note.dirty]).toEqual(['Full.', true]);
});

it('asks which text to go on with after a change elsewhere', async () => {
	Object.assign(server, { body: 'theirs', version: 5 });
	type('mine');
	expect(await note.save()).toBe(false);
	expect(note.conflict?.body).toBe('theirs');
	type('mine!');
	expect(await note.save()).toBe(false);
	await note.choose('mine');
	expect(server).toMatchObject({ body: 'mine!', version: 6 });
	expect(posts.at(-1)).toMatchObject({ apart: true });

	Object.assign(server, { body: 'again', version: 9 });
	type('more');
	await note.save();
	await note.choose('theirs');
	expect([note.body, note.dirty, note.version]).toEqual(['again', false, 9]);
	await note.choose('mine');
	expect(server.version).toBe(9);
});

it('puts an earlier version back', async () => {
	type('new');
	expect(await note.restore({ title: 'Old', body: 'old' })).toBe(true);
	expect(posts).toMatchObject([{ body: 'new' }, { title: 'Old', body: 'old', apart: true }]);
	server.mode = 'down';
	type('x');
	expect(await note.restore({ title: 'Old', body: 'old' })).toBe(false);
	expect(note.body).toBe('x');
});

it('picks up changes from elsewhere while nothing is written', async () => {
	Object.assign(server, { body: 'theirs', version: 2 });
	await note.refresh();
	expect(note.body).toBe('theirs');
	Object.assign(server, { body: 'later', version: 3 });
	type('mine');
	await note.refresh();
	expect(note.body).toBe('mine');
	server.mode = 'down';
	await new NoteSaver({ id: 'z', title: '', body: '', version: 1 }).refresh();
});

it('goes on with text that was not saved when the note is opened again', async () => {
	const loaded = { id: 'open', title: 'Run', body: '', version: 1 };
	note = openNote(loaded);
	expect(anyUnsaved()).toBe(false);
	type('a');
	expect(anyUnsaved()).toBe(true);
	expect(openNote(loaded)).toBe(note);
	await note.save();
	expect(openNote(loaded)).toBe(note);
	expect(openNote({ ...loaded, version: 8 })).not.toBe(note);
});
