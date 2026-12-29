// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({
	goto: vi.fn((url: URL) => Promise.resolve(void url)),
	leave: () => {},
	page: { url: new URL('http://localhost/characters?tag=Runner&q=old') }
}));
vi.mock('$app/navigation', () => ({
	goto: nav.goto,
	beforeNavigate: (fn: () => void) => (nav.leave = fn)
}));
vi.mock('$app/state', () => ({ page: nav.page }));
vi.mock('svelte', async (original) => ({ ...(await original<object>()), onDestroy: () => {} }));
const { LiveSearch } = await import('./live-search.svelte.ts');

beforeEach(() => {
	vi.useFakeTimers();
	nav.goto.mockClear();
});
afterEach(() => vi.useRealTimers());
const shown = () => nav.goto.mock.calls.map(([url]) => url.search);

it('searches once the typing stops, and keeps the other filters', () => {
	const search = new LiveSearch('old');
	expect(search.query).toBe('old');
	for (const text of ['r', 'ra', 'raz']) {
		search.query = text;
		search.soon();
		vi.advanceTimersByTime(100);
	}
	expect(shown()).toEqual([]);
	vi.advanceTimersByTime(250);
	expect(shown()).toEqual(['?tag=Runner&q=raz']);
	search.query = '';
	search.soon();
	vi.advanceTimersByTime(250);
	expect(shown()[1]).toBe('?tag=Runner');
});

it('drops a waiting search when another page is opened', () => {
	new LiveSearch('x').soon();
	nav.leave();
	vi.advanceTimersByTime(1000);
	expect(shown()).toEqual([]);
});

it('sets a filter at once', () => {
	new LiveSearch('old').show('owner', 'u1');
	expect(shown()).toEqual(['?tag=Runner&q=old&owner=u1']);
});

it('keeps both changes when they are made close together', () => {
	const search = new LiveSearch('');
	search.query = 'raz';
	search.soon();
	search.show('owner', 'u1');
	search.query = 'razor';
	search.soon();
	vi.advanceTimersByTime(250);
	expect(shown()).toEqual(['?tag=Runner&q=raz&owner=u1', '?tag=Runner&q=razor&owner=u1']);
});
