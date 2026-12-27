// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** As much of IndexedDB as the cache uses: one store, answering a moment later. */
function fakeIndexedDb(rows: Map<string, { hash: string }>) {
	const request = (result?: unknown) => {
		const req: Record<string, unknown> = { result };
		queueMicrotask(() => {
			(req.onupgradeneeded as (() => void) | undefined)?.();
			(req.onsuccess as () => void)();
		});
		return req;
	};
	const store = {
		get: (hash: string) => request(rows.get(hash)),
		getAll: () => request([...rows.values()]),
		put: (row: { hash: string }) => request(void rows.set(row.hash, row)),
		delete: (hash: string) => request(void rows.delete(hash))
	};
	const db = {
		createObjectStore: () => {},
		transaction: () => ({ objectStore: () => store }),
		close: () => {}
	};
	return { open: () => request(db) };
}

let rows: Map<string, { hash: string }>;
const fetcher = vi.fn<typeof fetch>();
const serve = (hash: string | null) =>
	fetcher.mockResolvedValueOnce(
		Response.json({ books: [hash] }, { headers: hash ? { 'x-bundle-hash': hash } : {} })
	);
/** The loader of a page that was just opened, with nothing in memory. */
const freshPage = async () => {
	vi.resetModules();
	return (await import('./bundle-cache.ts')).loadRulesBundle;
};

beforeEach(() => {
	rows = new Map();
	fetcher.mockReset();
	vi.useFakeTimers({ toFake: ['Date'], now: 0 });
	vi.stubGlobal('indexedDB', fakeIndexedDb(rows));
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('loadRulesBundle', () => {
	it('downloads a version once, also across page loads', async () => {
		let load = await freshPage();
		serve('h1');
		const first = await load('a b', 'h1', fetcher);
		expect(first).toEqual({ hash: 'h1', bundle: { books: ['h1'] } });
		expect(fetcher).toHaveBeenCalledWith('/api/rulesets/a%20b/bundle');
		expect(await load('a b', 'h1', fetcher)).toEqual(first);
		load = await freshPage();
		expect(await load('a b', 'h1', fetcher)).toEqual(first);
		expect(fetcher).toHaveBeenCalledOnce();
	});

	it('downloads again when the ruleset was compiled anew, and keeps three versions', async () => {
		const load = await freshPage();
		for (const hash of ['h1', 'h2', 'h3', 'h4']) {
			vi.advanceTimersByTime(1000);
			serve(hash);
			await load('r', hash, fetcher);
		}
		expect([...rows.keys()]).toEqual(['h2', 'h3', 'h4']);
	});

	it('learns the version from the server when the page does not know it', async () => {
		const load = await freshPage();
		serve('h9');
		expect((await load('r', null, fetcher)).hash).toBe('h9');
		expect(rows.has('h9')).toBe(true);
	});

	it('works without IndexedDB', async () => {
		const refused = () => {
			const req: { onerror?: () => void } = {};
			queueMicrotask(() => req.onerror?.());
			return req;
		};
		for (const idb of [undefined, { open: refused }]) {
			vi.stubGlobal('indexedDB', idb);
			const load = await freshPage();
			serve('h1');
			expect(await load('r', 'h1', fetcher)).toMatchObject({ hash: 'h1' });
		}
		expect(fetcher).toHaveBeenCalledTimes(2);
	});

	it('says when the download fails', async () => {
		const load = await freshPage();
		fetcher.mockResolvedValueOnce(new Response('', { status: 500 }));
		await expect(load('r', 'h1', fetcher)).rejects.toThrow('Could not load rules data (500).');
	});
});
