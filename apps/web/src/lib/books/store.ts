// SPDX-License-Identifier: GPL-3.0-or-later
// Which PDF belongs to which rulebook, kept in this browser. The server never learns of them.
import type { Source } from './sources.ts';

export interface LinkedBook {
	code: string;
	name: string;
	fileName: string;
	/** What to add to a printed page number to get the PDF's page, as in Chummer. */
	offset: number;
	/** Set when the reader corrected the offset, which then outlasts another scan. */
	corrected?: boolean;
	source: Source;
}

const STORE = 'books';

function openDb(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const req = indexedDB.open('chummer-books', 1);
		req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'code' });
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error ?? new Error('IndexedDB is not available'));
	});
}

/** Run one request and wait until it is on disk: a full disk only shows when the change commits. */
async function run<T>(
	mode: IDBTransactionMode,
	make: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
	const db = await openDb();
	try {
		return await new Promise<T>((resolve, reject) => {
			const tx = db.transaction(STORE, mode);
			const req = make(tx.objectStore(STORE));
			const fail = () => reject(tx.error ?? req.error ?? new Error('IndexedDB request failed'));
			tx.oncomplete = () => resolve(req.result);
			tx.onerror = fail;
			tx.onabort = fail;
		});
	} finally {
		db.close();
	}
}

export const allBooks = () => run('readonly', (s) => s.getAll() as IDBRequest<LinkedBook[]>);
export const saveBook = (book: LinkedBook) => run('readwrite', (s) => s.put(book));
export const removeBook = (code: string) => run('readwrite', (s) => s.delete(code));
