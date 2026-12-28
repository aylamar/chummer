// SPDX-License-Identifier: GPL-3.0-or-later
// Prices, availability and essence of a rated item in words: the data writes them as formulas over
// the rating (FixedValues(39000,149000,217000), Rating * 250), which nobody should have to work out.
import { formatAvailability, parseAvailability } from '@chummer/expr';
import { costAt } from './browse.ts';
import { formatNumber } from './numbers.ts';

/** The ratings an item comes in; `max` is undefined when it depends on the character. */
export interface Ratings {
	min: number;
	max: number | undefined;
}

/** The ratings from a record's <minrating> and <rating> or <maxrating>. */
export function ratingsOf(texts: {
	minrating?: string;
	rating?: string;
	maxrating?: string;
}): Ratings {
	const max = texts.rating || texts.maxrating;
	const n = max ? Number(max) : 0;
	return {
		min: Math.max(1, Number(texts.minrating) || 0),
		max: Number.isFinite(n) ? n : undefined
	};
}

const plain = (s: string) => /^-?[\d,.]+$/.test(s);
const rated = (expr: string) => /Rating|FixedValues/i.test(expr);

function range(expr: string, r: Ratings, at: (rating: number) => string): string {
	if (!rated(expr)) return at(r.min);
	const low = at(r.min);
	if (r.max === undefined) return `from ${low}`;
	const high = at(Math.max(r.min, r.max));
	return low === high ? low : `${low} to ${high}`;
}

/** A price such as "250¥", "39,000 to 217,000¥" or, for a cost set by what it is fitted to, "". */
export function priceText(expr: string | undefined, r: Ratings): string {
	if (!expr) return '';
	const chosen = /^Variable\((\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?\)$/.exec(expr);
	if (chosen) {
		const [low, high] = chosen.slice(1).map((n) => n && formatNumber(Number(n)));
		return high ? `${low} to ${high}¥` : `from ${low}¥`;
	}
	const text = range(expr, r, (n) => costAt(expr, n));
	return text.split(' ').every((w) => plain(w) || w === 'to' || w === 'from') ? `${text}¥` : '';
}

/** Availability such as "8R" or "8R to 20R". */
export const availText = (expr: string | undefined, r: Ratings): string =>
	expr ? range(expr, r, (n) => formatAvailability(parseAvailability(expr, n))) : '';

/** A number that depends on the rating, such as essence: "2 to 5". */
export const numberText = (expr: string, r: Ratings): string =>
	range(expr, r, (n) => costAt(expr, n));
