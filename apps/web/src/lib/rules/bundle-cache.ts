// SPDX-License-Identifier: GPL-3.0-or-later
// Browser-side loader for compiled rules bundles. Bundles are immutable per hash, so they are kept in
// IndexedDB and only downloaded again when the ruleset is recompiled.
import type { RulesBundle } from '@chummer/data';

const DB_NAME = 'chummer-web';
const STORE = 'bundles';
const KEEP = 3;

interface Entry {
	hash: string;
	bundle: RulesBundle;
	savedAt: number;
}

function openDb(): Promise<IDBDatabase | null> {
	if (typeof indexedDB === 'undefined') return Promise.resolve(null);
	return new Promise((resolve) => {
		const req = indexedDB.open(DB_NAME, 1);
		req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'hash' });
		req.onsuccess = () => resolve(req.result);
		// Private browsing can refuse IndexedDB; the bundle is then fetched each time.
		req.onerror = () => resolve(null);
	});
}

function done<T>(req: IDBRequest<T>): Promise<T> {
	return new Promise((resolve, reject) => {
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
	});
}

async function getCached(hash: string): Promise<RulesBundle | undefined> {
	const db = await openDb();
	if (!db) return undefined;
	try {
		const e = (await done(db.transaction(STORE).objectStore(STORE).get(hash))) as Entry | undefined;
		return e?.bundle;
	} catch {
		return undefined;
	} finally {
		db.close();
	}
}

async function putCached(hash: string, bundle: RulesBundle): Promise<void> {
	const db = await openDb();
	if (!db) return;
	try {
		const store = db.transaction(STORE, 'readwrite').objectStore(STORE);
		await done(store.put({ hash, bundle, savedAt: Date.now() } satisfies Entry));
		const all = (await done(store.getAll())) as Entry[];
		all.sort((a, b) => b.savedAt - a.savedAt);
		for (const old of all.slice(KEEP)) await done(store.delete(old.hash));
	} catch {
		// Quota errors only cost a re-download later.
	} finally {
		db.close();
	}
}

const memory = new Map<string, RulesBundle>();

/**
 * Load the bundle of a ruleset. `hash` is the compiled hash the page knows about; when it is null
 * (not compiled yet) the server compiles on demand and the hash comes back in a header.
 */
export async function loadRulesBundle(
	rulesetId: string,
	hash: string | null,
	fetcher: typeof fetch = fetch
): Promise<{ hash: string; bundle: RulesBundle }> {
	if (hash) {
		const hit = memory.get(hash) ?? (await getCached(hash));
		if (hit) {
			memory.set(hash, hit);
			return { hash, bundle: hit };
		}
	}
	const res = await fetcher(`/api/rulesets/${encodeURIComponent(rulesetId)}/bundle`);
	if (!res.ok) throw new Error(`Could not load rules data (${res.status}).`);
	const bundle = (await res.json()) as RulesBundle;
	const got = res.headers.get('x-bundle-hash') ?? hash ?? '';
	memory.set(got, bundle);
	if (got) await putCached(got, bundle);
	return { hash: got, bundle };
}
