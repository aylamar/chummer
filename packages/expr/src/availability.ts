// SPDX-License-Identifier: GPL-3.0-or-later
//
// Availability strings such as `12`, `+2`, `(Rating * 2)R`, `FixedValues(4,8,12)F`.
// Port of Chummer/Backend/Datastructures/AvailabilityValue.cs: AvailabilityValue(int, string, int, bool).

import { evaluate, type Resolver, type Scope } from './evaluate.ts';
import { processFixedValues } from './fixed-values.ts';

export type AvailabilitySuffix = '' | 'R' | 'F';

export interface Availability {
	/** Never below 0. */
	value: number;
	/** '' for legal, 'R' restricted, 'F' forbidden. */
	suffix: AvailabilitySuffix;
	/** The value adds to the parent item's availability (string started with + or -). */
	addToParent: boolean;
}

/**
 * Round the way Chummer's StandardRound does: up for positive numbers, down for negative ones
 * (away from zero). Port of Chummer/Backend/Static/Extensions/DoubleExtensions.cs: StandardRound.
 */
export const standardRound = (n: number): number => (n >= 0 ? Math.ceil(n) : Math.floor(n));

const plainNumber = /^\s*-?\d+(\.\d+)?\s*$/;

/** Port of CommonFunctions.DoesNeedXPathProcessingToBeConvertedToNumber. */
export function needsXPathProcessing(expr: string): boolean {
	if (expr.trim() === '') return false;
	// Chummer's list leaves out 'e' and 'E' so that numbers like 1e3 still parse.
	if (/[a-df-zA-DF-Z()[\]{}!=<>&;+*/\\÷×∙]/.test(expr)) return true;
	const t = expr.trim();
	const lastMinus = t.lastIndexOf('-');
	if (lastMinus >= 1) return true;
	if (lastMinus === 0 && (t.length <= 1 || !/\d/.test(t[1]!))) return true;
	return !plainNumber.test(t);
}

function withRating(scope: Scope | undefined, rating: number): Resolver {
	return (name, braced) => {
		if (name === 'Rating') return rating;
		if (!scope) return undefined;
		if (typeof scope === 'function') return scope(name, braced);
		return Object.hasOwn(scope, name) ? scope[name] : undefined;
	};
}

/**
 * Parse and evaluate an availability string at a given rating.
 * `bonus` is added before clamping, as Chummer does for availability improvements.
 */
export function parseAvailability(
	input: string,
	rating = 0,
	scope?: Scope,
	bonus = 0
): Availability {
	let expr = input.trim();
	if (!needsXPathProcessing(expr)) {
		const n = expr === '' ? 0 : Number(expr);
		return {
			value: Math.max(standardRound(n) + bonus, 0),
			suffix: '',
			addToParent: expr.startsWith('+') || expr.startsWith('-')
		};
	}

	expr = processFixedValues(expr, rating);
	let suffix: AvailabilitySuffix = '';
	let addToParent = false;
	const last = expr[expr.length - 1];
	if (last === 'F' || last === 'R') {
		suffix = last;
		expr = expr.slice(0, -1);
	}
	if (expr.startsWith('+') || expr.startsWith('-')) {
		// CHUMMER: the sign is dropped, so "-2" adds 2 to the parent. Data only uses '+'.
		addToParent = true;
		expr = expr.slice(1);
	}
	let value: number;
	try {
		value = standardRound(evaluate(expr, withRating(scope, rating))) + bonus;
	} catch {
		// CHUMMER: a failed evaluation falls back to the bonus alone.
		value = bonus;
	}
	return { value: Math.max(value, 0), suffix, addToParent };
}

/** Format as Chummer shows it, e.g. "+4R" or "12F". */
export function formatAvailability(a: Availability): string {
	return `${a.addToParent ? '+' : ''}${a.value}${a.suffix}`;
}
