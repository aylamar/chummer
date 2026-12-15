// SPDX-License-Identifier: GPL-3.0-or-later
//
// FixedValues(a,b,c) picks one value per rating: a at rating 1, b at rating 2, and so on.
// Port of Chummer/Backend/Static/Extensions/StringExtensions.cs: ProcessFixedValuesString and
// ProcessFixedValuesStringCore.

/** Split on commas that are not inside parentheses or brackets. */
export function splitTopLevel(s: string, sep = ','): string[] {
	const parts: string[] = [];
	let depth = 0;
	let start = 0;
	for (let i = 0; i < s.length; i++) {
		const c = s[i];
		if (c === '(' || c === '[' || c === '{') depth++;
		else if (c === ')' || c === ']' || c === '}') depth--;
		else if (c === sep && depth === 0) {
			parts.push(s.slice(start, i));
			start = i + 1;
		}
	}
	parts.push(s.slice(start));
	return parts;
}

/** Index of the parenthesis that closes the one opened at `open`, or -1. */
function closingParen(s: string, open: number): number {
	let depth = 0;
	for (let i = open; i < s.length; i++) {
		if (s[i] === '(') depth++;
		else if (s[i] === ')') {
			depth--;
			if (depth === 0) return i;
		}
	}
	return -1;
}

/**
 * Pick the value for `rating` from every FixedValues(...) in the string.
 * Ratings past the end use the last value; ratings below 1 use the first (CHUMMER: the C# code
 * takes the first entry for any rating it cannot index, except int.MaxValue which takes the last).
 */
export function processFixedValues(input: string, rating: number): string {
	const marker = 'FixedValues(';
	let s = input;
	for (;;) {
		const at = s.indexOf(marker);
		if (at < 0) return s;
		const open = at + marker.length - 1;
		const close = closingParen(s, open);
		if (close < 0) {
			// Unbalanced: Chummer falls back to the text after the marker.
			return s.slice(0, at) + pick(s.slice(open + 1), rating);
		}
		s = s.slice(0, at) + pick(s.slice(open + 1, close), rating) + s.slice(close + 1);
	}
}

function pick(inner: string, rating: number): string {
	const values = splitTopLevel(inner);
	const idx =
		rating === Number.MAX_SAFE_INTEGER || rating >= values.length
			? values.length - 1
			: Math.max(0, Math.floor(rating) - 1);
	return values[idx]!.trim();
}

/** Number of values in the first FixedValues(...) of the string, or 0 when there is none. */
export function fixedValuesCount(input: string): number {
	const at = input.indexOf('FixedValues(');
	if (at < 0) return 0;
	const open = at + 'FixedValues('.length - 1;
	const close = closingParen(input, open);
	return splitTopLevel(input.slice(open + 1, close < 0 ? undefined : close)).length;
}
