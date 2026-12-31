// SPDX-License-Identifier: GPL-3.0-or-later
// The rulebook PDFs linked in this browser, and the one that is open.
import { assign, type Hit, type KnownBook } from './match.ts';
import { scanPdf } from './pdf.ts';
import { BookError, readSource, type FoundFile, type Source } from './sources.ts';
import { allBooks, removeBook, saveBook, sourceOf, type LinkedBook } from './store.ts';

export interface Viewing {
	book: LinkedBook;
	/** The printed page to open at. */
	page: number;
	file: Promise<Blob>;
}

class Library {
	/** The linked books by code. Empty until load() is done. */
	books = $state.raw<Record<string, LinkedBook>>({});
	viewing = $state.raw<Viewing | null>(null);
	/** Where the PDFs are that were linked or opened since the page loaded. */
	private sources = new Map<string, Source>();

	async load() {
		try {
			this.books = Object.fromEntries((await allBooks()).map((b) => [b.code, b]));
		} catch {
			// Private browsing can refuse IndexedDB. References then stay plain text.
		}
	}

	/** Open a book at a printed page. Call it from a tap (see readSource). */
	open(code: string, page: number) {
		const book = this.books[code];
		if (!book) return;
		const file = this.read(code);
		file.catch(() => {}); // The viewer says what went wrong.
		this.viewing = { book, page, file };
	}

	private async read(code: string): Promise<Blob> {
		const source = this.sources.get(code) ?? (await sourceOf(code));
		if (!source) throw new BookError('This book is no longer linked. Choose its PDF again.');
		this.sources.set(code, source);
		return readSource(source);
	}

	async save(book: LinkedBook, source?: Source) {
		await saveBook(book, source);
		if (source) this.sources.set(book.code, source);
		this.books = { ...this.books, [book.code]: book };
		if (this.viewing?.book.code === book.code) this.viewing = { ...this.viewing, book };
	}

	async remove(code: string) {
		await removeBook(code);
		this.sources.delete(code);
		this.books = Object.fromEntries(Object.entries(this.books).filter(([c]) => c !== code));
	}

	/** Link a file to a book. */
	link(book: KnownBook, found: FoundFile, offset = 0) {
		const old = this.books[book.code];
		const same = old?.corrected && old.fileName === found.name;
		return this.save(
			{
				code: book.code,
				name: book.name,
				fileName: found.name,
				offset: same ? old.offset : offset,
				...(same ? { corrected: true } : {})
			},
			found.source
		);
	}

	/** Find out which books some files are and link them. Returns the files that are none. */
	async add(
		files: readonly FoundFile[],
		books: readonly KnownBook[],
		progress: (done: number, name: string) => void
	): Promise<{ linked: number; unknown: FoundFile[] }> {
		const scanned: { file: FoundFile; hits: Hit[] }[] = [];
		for (const file of files) {
			progress(scanned.length, file.name);
			scanned.push({ file, hits: await scanPdf(file.name, file.file, books) });
		}
		const best = assign(scanned);
		for (const [code, { file, offset }] of best)
			await this.link(
				books.find((b) => b.code === code)!,
				file,
				offset
			);
		const used = new Set([...best.values()].map((b) => b.file));
		return { linked: best.size, unknown: files.filter((f) => !used.has(f)) };
	}
}

export const library = new Library();

/** The first page of a reference, which can also be a range. */
export const pageNumber = (page: string | undefined) => {
	const n = parseInt(page ?? '', 10);
	return Number.isNaN(n) ? undefined : n;
};
