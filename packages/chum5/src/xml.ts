// SPDX-License-Identifier: GPL-3.0-or-later
// Small readers for the XML of a saved character.
import type { XmlNodeJson } from '@chummer/data';

export type Node = XmlNodeJson;

export const child = (n: Node | undefined, name: string): Node | undefined =>
	n?.c?.find((c) => c.n === name);

/** Items of a collection, e.g. list(ch, 'qualities', 'quality'). */
export const list = (n: Node | undefined, section: string, item: string): Node[] =>
	child(n, section)?.c?.filter((c) => c.n === item) ?? [];

/** Inner text of a child element, or undefined when it is missing. */
export function text(n: Node | undefined, name: string): string | undefined {
	const c = child(n, name);
	if (!c) return undefined;
	if (!c.c?.length) return c.t ?? '';
	return (c.t ?? '') + c.c.map((x) => x.t ?? '').join('');
}

/** Text that is undefined when empty. */
export const opt = (n: Node | undefined, name: string): string | undefined => {
	const v = text(n, name)?.trim();
	return v ? v : undefined;
};

export const bool = (n: Node | undefined, name: string, fallback = false): boolean => {
	const v = text(n, name);
	return v === undefined || v === '' ? fallback : v.trim().toLowerCase() === 'true';
};

/**
 * A flag saved as a count, on above 0. Port of Chummer/Backend/Improvements/Improvement.cs: Load
 * and Save (<enabled>, <addtorating>): newer versions write 1 or 0, older ones True or False.
 */
export const flag = (n: Node | undefined, name: string, fallback = false): boolean =>
	/^\s*[+-]?\d+\s*$/.test(text(n, name) ?? '') ? num(n, name) > 0 : bool(n, name, fallback);

/** A number in invariant culture, as Chummer writes them. */
export function num(n: Node | undefined, name: string, fallback = 0): number {
	const v = text(n, name);
	if (v === undefined || v.trim() === '') return fallback;
	const x = Number(v.trim());
	return Number.isFinite(x) ? x : fallback;
}

/**
 * Largest whole number read from a file. These are ratings, levels and counts, and the engine
 * counts through some of them one by one, so a made-up value of billions would hang the server.
 */
export const MAX_INT = 1_000_000;

export const int = (n: Node | undefined, name: string, fallback = 0): number =>
	Math.max(-MAX_INT, Math.min(MAX_INT, Math.trunc(num(n, name, fallback))));

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isGuid = (s: string | undefined): s is string => !!s && GUID.test(s.trim());
export const EMPTY_GUID = '00000000-0000-0000-0000-000000000000';

/** The data record id an item points at: <sourceid>, else <id> when it holds a GUID. */
export function sourceIdOf(n: Node): string {
	for (const f of ['sourceid', 'suid', 'id']) {
		const v = text(n, f)?.trim();
		if (isGuid(v) && v !== EMPTY_GUID) return v.toLowerCase();
	}
	return '';
}
