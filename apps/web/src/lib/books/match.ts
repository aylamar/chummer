// SPDX-License-Identifier: GPL-3.0-or-later
// Tells which rulebook a PDF is and how its pages are counted, from its text or else its name.

export interface KnownBook {
	code: string;
	name: string;
	/** A sentence near the front of the book, by language, and the page number printed there. */
	matches: { language: string; text: string; page: number }[];
}

/** One way a PDF may be a book. Lower ranks are surer. */
export interface Hit {
	code: string;
	/** What to add to a printed page number to get the PDF's page. */
	offset: number;
	rank: 0 | 1 | 2;
}

/** Letters and digits only: PDFs break text in odd places and use their own quotes and ligatures. */
export const squash = (text: string) =>
	text
		.normalize('NFKD')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * The books whose sentence is on one of these pages, the first being page 1 of the PDF.
 *
 * Port of Chummer/Forms/EditGlobalSettings.cs: ScanPDFForMatchingText.
 * CHUMMER: it looks for the sentences of its own language first and the others after that. The page
 * numbers in the data are those of the English books, so English comes first here.
 */
export function booksInText(pages: readonly string[], books: readonly KnownBook[]): Hit[] {
	const texts = pages.map(squash);
	return books.flatMap((book) => {
		const hits = book.matches.flatMap((m): Hit[] => {
			const wanted = squash(m.text);
			const at = wanted ? texts.findIndex((t) => t.includes(wanted)) : -1;
			if (at < 0) return [];
			return [{ code: book.code, offset: at + 1 - m.page, rank: m.language === 'en-us' ? 0 : 1 }];
		});
		return hits.sort((a, b) => a.rank - b.rank).slice(0, 1);
	});
}

/** Words that the file of the core book may have beside the game's name. */
const CORE_WORDS = /core|master|rule|book|cat\d+[a-z]?|pdf|s$/g;

/** The book a file is named after, such as "SR5.pdf" or "Shadowrun 5E - Run Faster.pdf". */
export function bookByName(fileName: string, books: readonly KnownBook[]): string | undefined {
	const stem = fileName.replace(/\.pdf$/i, '');
	const name = squash(stem);
	const exact = books.find((b) => squash(b.code) === name || squash(title(b)) === name);
	if (exact) return exact.code;
	// The core book is called what the game is, which the names of the other files often start with.
	const isCore = (b: KnownBook) => squash(b.name).startsWith('shadowrun5');
	const words = stem.split(/[^\p{L}\p{N}]+/u);
	const others = books.filter((b) => !isCore(b));
	const named = others
		.filter((b) => name.includes(squash(title(b))))
		.sort((a, b) => title(b).length - title(a).length)[0];
	const coded = others.find((b) => words.includes(b.code));
	if (named ?? coded) return (named ?? coded).code;
	return books.find(
		(b) =>
			isCore(b) &&
			[b.name, b.code].some(
				(n) =>
					name.includes(squash(n)) &&
					name.replace(squash(n), '').replace(CORE_WORDS, '').length <= 3
			)
	)?.code;
}

const title = (b: KnownBook) => b.name.replace(/\(German-Only\)/, '');

/** The offset by the page labels a PDF may carry, from the middle of it, past any front matter. */
export function offsetByLabels(labels: readonly string[] | null): number {
	const at = Math.floor((labels?.length ?? 0) / 2);
	const label = labels?.[at] ?? '';
	return /^\d+$/.test(label) ? at + 1 - Number(label) : 0;
}

/** The best PDF for each book. A PDF can hold several books, as in Chummer. */
export function assign<T>(files: readonly { file: T; hits: readonly Hit[] }[]) {
	const out = new Map<string, Hit & { file: T }>();
	for (const { file, hits } of files)
		for (const hit of hits) {
			const other = out.get(hit.code);
			if (!other || hit.rank < other.rank) out.set(hit.code, { ...hit, file });
		}
	return out;
}
