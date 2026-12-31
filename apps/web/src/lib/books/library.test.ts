// SPDX-License-Identifier: GPL-3.0-or-later
// Finding, linking and opening books, with stand-ins for the browser's storage and file pickers.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makePdf } from '../../../e2e/pdf.ts';
import { library, pageNumber } from './library.svelte.ts';
import type { KnownBook } from './match.ts';
import { scanPdf } from './pdf.ts';
import {
	pdfsIn,
	pickFiles,
	pickFolder,
	readSource,
	remembersFiles,
	uploadedPdfs
} from './sources.ts';

// Node loads PDF.js's worker from disk.
vi.mock('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url', () => ({
	default: import.meta.resolve('pdfjs-dist/legacy/build/pdf.worker.min.mjs')
}));

const known: KnownBook[] = [
	{
		code: 'SR5',
		name: 'Shadowrun 5th Edition',
		matches: [{ language: 'en-us', text: 'Everything has a price', page: 2 }]
	},
	{ code: 'RF', name: 'Run Faster', matches: [] }
];
const pdf = (name: string, pages: string[], labels?: number) =>
	new File([new Uint8Array(makePdf(pages, labels))], name);
const core = () => pdf('a.pdf', ['Cover', 'Contents', 'Everything has a price']);

const fileHandle = (file: File, allowed = true) => ({
	kind: 'file',
	name: file.name,
	getFile: () => Promise.resolve(file),
	queryPermission: () => Promise.resolve('prompt'),
	requestPermission: () => Promise.resolve(allowed ? 'granted' : 'denied')
});
type Entry = ReturnType<typeof fileHandle> | ReturnType<typeof folderHandle>;
function folderHandle(entries: Record<string, unknown>): object {
	const get = (name: string) =>
		name in entries
			? Promise.resolve(entries[name])
			: Promise.reject(new DOMException('gone', 'NotFoundError'));
	return {
		kind: 'directory',
		// eslint-disable-next-line @typescript-eslint/require-await
		entries: async function* () {
			yield* Object.entries(entries) as [string, Entry][];
		},
		getDirectoryHandle: get,
		getFileHandle: get,
		queryPermission: () => Promise.resolve('granted')
	};
}
const asFolder = (h: object) => h as unknown as FileSystemDirectoryHandle;

let stores: Record<string, Map<string, unknown>>;
beforeEach(() => {
	stores = { books: new Map(), sources: new Map() };
	const request = (result?: unknown) => {
		const req: Record<string, unknown> = { result };
		queueMicrotask(() => {
			(req.onupgradeneeded as (() => void) | undefined)?.();
			(req.onsuccess as (() => void) | undefined)?.();
		});
		return req;
	};
	const db = {
		createObjectStore: () => {},
		close: () => {},
		transaction: () => {
			const tx: Record<string, unknown> = {
				objectStore: (name: string) => ({
					getAll: () => request([...stores[name].values()]),
					get: (code: string) => request(stores[name].get(code)),
					put: (row: { code: string }, key = row.code) => request(void stores[name].set(key, row)),
					delete: (code: string) => request(void stores[name].delete(code))
				})
			};
			setTimeout(() => (tx.oncomplete as () => void)());
			return tx;
		}
	};
	vi.stubGlobal('indexedDB', { open: () => request(db) });
	library.books = {};
	library.viewing = null;
});
afterEach(() => vi.unstubAllGlobals());

it('reads which book a PDF is, and falls back on its name', async () => {
	expect(await scanPdf('a.pdf', core(), known)).toEqual([{ code: 'SR5', offset: 1, rank: 0 }]);
	const named = pdf('Run Faster.pdf', ['A', 'B', 'C'], 5);
	expect(await scanPdf(named.name, named, known)).toEqual([{ code: 'RF', offset: -4, rank: 2 }]);
	expect(await scanPdf('Other.pdf', core(), [])).toEqual([]);
	expect(await scanPdf('SR5.pdf', new File(['not a PDF'], 'SR5.pdf'), known)).toEqual([]);
});

it('links what it finds, keeps a corrected offset, and forgets a removed book', async () => {
	const files = uploadedPdfs([
		pdf('Zoo.pdf', ['Animals']),
		core(),
		new File([''], 'notes.txt'),
		new File([''], '._a.pdf')
	]);
	expect(files.map((f) => f.name)).toEqual(['a.pdf', 'Zoo.pdf']);
	const progress = vi.fn();
	const got = await library.add(files, known, progress);
	expect(got).toMatchObject({ linked: 1, unknown: [{ name: 'Zoo.pdf' }] });
	expect(progress).toHaveBeenLastCalledWith(1, 'Zoo.pdf');

	library.books = {};
	await library.load();
	expect(library.books.SR5).toMatchObject({ fileName: 'a.pdf', offset: 1 });
	library.open('SR5', 168);
	expect(library.viewing).toMatchObject({ page: 168, book: { code: 'SR5' } });
	expect(await library.viewing!.file).toBe(files[0].file);

	await library.save({ ...library.books.SR5, offset: 3, corrected: true });
	expect(library.viewing!.book.offset).toBe(3);
	await library.add(files, known, progress);
	expect(library.books.SR5.offset).toBe(3);
	await library.remove('SR5');
	expect(library.books).toEqual({});
	expect([stores.books.size, stores.sources.size]).toEqual([0, 0]);
	library.viewing = null;
	library.open('SR5', 1);
	expect(library.viewing).toBeNull();
});

it('reads where a PDF is only when it is opened, also after the page was loaded again', async () => {
	const file = core();
	stores.books.set('SR5', { code: 'SR5', name: 'Core', fileName: 'a.pdf', offset: 0 });
	stores.books.set('RF', { code: 'RF', name: 'Run Faster', fileName: 'b.pdf', offset: 0 });
	stores.sources.set('SR5', { copy: file });
	const reading = vi.spyOn(stores.sources, 'get');
	await library.load();
	expect(reading).not.toHaveBeenCalled();
	library.open('SR5', 1);
	expect(await library.viewing!.file).toBe(file);
	library.open('RF', 1);
	await expect(library.viewing!.file).rejects.toThrow('no longer linked');
});

it('leaves references alone where the browser keeps nothing', async () => {
	vi.stubGlobal('indexedDB', {
		open: () => {
			const req: Record<string, unknown> = {};
			queueMicrotask(() => (req.onerror as () => void)());
			return req;
		}
	});
	await library.load();
	expect(library.books).toEqual({});
});

it('finds PDFs in a folder and the folders in it, and reads them again later', async () => {
	const file = core();
	const folder = folderHandle({
		More: folderHandle({ 'a.pdf': fileHandle(file) }),
		'cover.jpg': fileHandle(new File([''], 'cover.jpg'))
	});
	vi.stubGlobal('showDirectoryPicker', () => Promise.resolve(folder));
	expect(remembersFiles()).toBe(true);
	const [found, ...rest] = (await pickFolder())!;
	expect(rest).toEqual([]);
	expect(found.source).toEqual({ folder, path: ['More', 'a.pdf'] });
	expect(await readSource(found.source)).toBe(file);
	await expect(readSource({ folder: asFolder(folder), path: ['More', 'b.pdf'] })).rejects.toThrow(
		'no longer where it was'
	);
	expect(await pdfsIn(asFolder(folderHandle({})))).toEqual([]);
});

it('asks for access to a chosen file, and says so when it is refused', async () => {
	const file = core();
	vi.stubGlobal('showOpenFilePicker', () =>
		Promise.resolve([fileHandle(file), fileHandle(file, false)])
	);
	const [yes, no] = (await pickFiles())!;
	expect(await readSource(yes.source)).toBe(file);
	await expect(readSource(no.source)).rejects.toThrow('needs your permission to read this file');
});

it('does nothing when the picker is closed, and passes on real problems', async () => {
	vi.stubGlobal('showOpenFilePicker', () => Promise.reject(new DOMException('', 'AbortError')));
	expect(await pickFiles()).toBeNull();
	vi.stubGlobal('showDirectoryPicker', () => Promise.reject(new Error('broken')));
	await expect(pickFolder()).rejects.toThrow('broken');
});

it('reads the page of a reference', () => {
	expect(pageNumber('168')).toBe(168);
	expect(pageNumber('12-13')).toBe(12);
	expect(pageNumber('')).toBeUndefined();
	expect(pageNumber(undefined)).toBeUndefined();
});
