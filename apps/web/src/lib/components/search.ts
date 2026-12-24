// SPDX-License-Identifier: GPL-3.0-or-later
// Search for long lists on the sheet and the career page: skills, gear, qualities.

/** Whether every word of the query is somewhere in the texts, ignoring case and accents. */
export function matches(query: string, ...texts: (string | undefined)[]): boolean {
	const words = fold(query).split(/\s+/).filter(Boolean);
	if (!words.length) return true;
	const hay = fold(texts.filter(Boolean).join(' '));
	return words.every((w) => hay.includes(w));
}

const fold = (s: string) =>
	s
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase();

interface Tree<T> {
	children: T[];
}

/**
 * The items that match, or that hold a match. An item that matches keeps everything in it; an
 * item kept for its contents keeps only the contents that match.
 */
export function filterTree<T extends Tree<T>>(
	items: T[],
	query: string,
	text: (item: T) => string
): T[] {
	if (!query.trim()) return items;
	return items.flatMap((it) => {
		if (matches(query, text(it))) return [it];
		const children = filterTree(it.children, query, text);
		return children.length ? [{ ...it, children }] : [];
	});
}

/** How many items are inside these, at any depth, counting themselves. */
export const countTree = <T extends Tree<T>>(items: T[]): number =>
	items.reduce((n, it) => n + 1 + countTree(it.children), 0);
