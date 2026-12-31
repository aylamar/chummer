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
}

/**
 * Where the PDFs are is kept apart and only read to open one: in private windows, some versions of
 * Chromium crash when they read a remembered file, which must not happen on every page.
 */
const BOOKS = 'books';
const SOURCES = 'sources';

function openDb(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const req = indexedDB.open('chummer-books', 1);
		req.onupgradeneeded = () => {
			req.result.createObjectStore(BOOKS, { keyPath: 'code' });
			req.result.createObjectStore(SOURCES);
		};
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error ?? new Error('IndexedDB is not available'));
	});
}

/** Run requests, the last of which has the result, and wait until it is on disk: a full disk only shows when the change commits. */
async function run<T>(
	mode: IDBTransactionMode,
	make: (books: IDBObjectStore, sources: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
	const db = await openDb();
	try {
		return await new Promise<T>((resolve, reject) => {
			const tx = db.transaction([BOOKS, SOURCES], mode);
			const req = make(tx.objectStore(BOOKS), tx.objectStore(SOURCES));
			const fail = () => reject(tx.error ?? req.error ?? new Error('IndexedDB request failed'));
			tx.oncomplete = () => resolve(req.result);
			tx.onerror = fail;
			tx.onabort = fail;
		});
	} finally {
		db.close();
	}
}

export const allBooks = () =>
	run('readonly', (books) => books.getAll() as IDBRequest<LinkedBook[]>);
export const sourceOf = (code: string) =>
	run('readonly', (_, sources) => sources.get(code) as IDBRequest<Source | undefined>);
/** Save a book, and where its PDF is if that is new. */
export const saveBook = (book: LinkedBook, source?: Source) =>
	run('readwrite', (books, sources) => {
		if (source) sources.put(source, book.code);
		return books.put(book);
	});
export const removeBook = (code: string) =>
	run('readwrite', (books, sources) => {
		sources.delete(code);
		return books.delete(code);
	});
