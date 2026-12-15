// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import {
	evaluate,
	evaluateXPath,
	ExpressionError,
	needsEvaluation,
	normalizeMath,
	tryEvaluate,
	xpathRound
} from './evaluate.ts';

describe('normalizeMath', () => {
	it('rewrites Chummer math symbols to XPath', () => {
		expect(normalizeMath('[Rating/2]')).toBe('(Rating div 2)');
		expect(normalizeMath('+3 x 2')).toBe('3 * 2');
		expect(normalizeMath('2×3∙4÷2\\1')).toBe('2*3*4 div 2 div 1');
	});
});

describe('evaluate', () => {
	it('handles numbers and arithmetic with XPath precedence', () => {
		expect(evaluate('1 + 2 * 3')).toBe(7);
		expect(evaluate('(1 + 2) * 3')).toBe(9);
		expect(evaluate('10 div 4')).toBe(2.5);
		expect(evaluate('10 mod 4')).toBe(2);
		expect(evaluate('-7 mod 3')).toBe(-1);
		expect(evaluate('.5 + 0.25')).toBe(0.75);
		expect(evaluate('7 - -2')).toBe(9);
	});

	it('treats empty strings and a lone dash as zero, like Chummer', () => {
		expect(evaluate('')).toBe(0);
		expect(evaluate('  ')).toBe(0);
		expect(evaluate('-')).toBe(0);
	});

	it('resolves bare and braced tokens from a record scope', () => {
		expect(evaluate('Rating * 7500', { Rating: 3 })).toBe(22500);
		expect(evaluate('({STR}+1)', { STR: 5 })).toBe(6);
		expect(evaluate('{BODUnaug} div 2', { BODUnaug: 5 })).toBe(2.5);
		expect(evaluate('{Skill: Pistols} + 1', { 'Skill: Pistols': 4 })).toBe(5);
	});

	it('resolves tokens through a resolver function and reports braces', () => {
		const seen: string[] = [];
		const v = evaluate('Rating + {Rating}', (name, braced) => {
			seen.push(`${name}:${braced}`);
			return 2;
		});
		expect(v).toBe(4);
		expect(seen).toEqual(['Rating:false', 'Rating:true']);
	});

	it('supports XPath functions used in the data', () => {
		expect(evaluate('floor(7 div 2)')).toBe(3);
		expect(evaluate('ceiling(7 div 2)')).toBe(4);
		expect(evaluate('round(2.5)')).toBe(3);
		expect(evaluate('round(-2.5)')).toBe(-2);
		expect(evaluate('number(Body = 0) * 250 + Body * Body * 1000', { Body: 0 })).toBe(250);
		expect(evaluate('number(Body = 0) * 250 + Body * Body * 1000', { Body: 2 })).toBe(4000);
		expect(evaluate('-number(Rating >= 2)', { Rating: 3 })).toBe(-1);
		expect(evaluate('max(1, 5, 3) + min(2, 4)')).toBe(7);
	});

	it('evaluates comparisons and boolean logic', () => {
		expect(evaluateXPath('1 < 2 and 2 <= 2')).toBe(true);
		expect(evaluateXPath('1 > 2 or 3 >= 4')).toBe(false);
		expect(evaluateXPath('1 != 2')).toBe(true);
		expect(evaluateXPath("'a' = 'a'")).toBe(true);
		expect(evaluateXPath("'a' != 'b'")).toBe(true);
		expect(evaluateXPath('true() = 1')).toBe(true);
		expect(evaluateXPath("2 = '2'")).toBe(true);
		expect(evaluateXPath('not(false())')).toBe(true);
		expect(evaluateXPath("boolean('')")).toBe(false);
		expect(evaluateXPath('boolean(0)')).toBe(false);
	});

	it('supports string functions', () => {
		expect(evaluateXPath("concat('a', 1, true())")).toBe('a1true');
		expect(evaluateXPath("contains('Pistols', 'tol')")).toBe(true);
		expect(evaluateXPath("starts-with('Pistols', 'Pi')")).toBe(true);
		expect(evaluateXPath("string-length('abc')")).toBe(3);
		expect(evaluateXPath('string(1.5)')).toBe('1.5');
		expect(evaluateXPath('string(0 div 0)')).toBe('NaN');
		expect(evaluate("number('12') + number(' 3 ')")).toBe(15);
	});

	it('throws ExpressionError for bad input', () => {
		expect(() => evaluate('Rating * 2')).toThrow(ExpressionError);
		expect(() => evaluate('1 +')).toThrow(/Unexpected end/);
		expect(() => evaluate('(1 + 2')).toThrow(/Expected "\)"/);
		expect(() => evaluate('1 2')).toThrow(/trailing/);
		expect(() => evaluate('foo(1)')).toThrow(/Unknown function/);
		expect(() => evaluate('floor(1, 2)')).toThrow(/Wrong number/);
		expect(() => evaluate('div')).toThrow(/Unexpected name/);
		expect(() => evaluate('{STR')).toThrow(/Unclosed/);
		expect(() => evaluate("'abc")).toThrow(/Unclosed string/);
		expect(() => evaluate('1 # 2')).toThrow(/Unexpected character/);
		expect(() => evaluate("number('x')")).toThrow(/not a number/);
	});

	it('tryEvaluate returns undefined instead of throwing', () => {
		expect(tryEvaluate('Rating')).toBeUndefined();
		expect(tryEvaluate('Rating', { Rating: 2 })).toBe(2);
	});
});

describe('helpers', () => {
	it('needsEvaluation spots non-numeric strings', () => {
		expect(needsEvaluation('12')).toBe(false);
		expect(needsEvaluation('-1.5')).toBe(false);
		expect(needsEvaluation('Rating')).toBe(true);
		expect(needsEvaluation('1+1')).toBe(true);
	});

	it('xpathRound rounds halves up and keeps non-finite values', () => {
		expect(xpathRound(1.5)).toBe(2);
		expect(xpathRound(-1.5)).toBe(-1);
		expect(xpathRound(Infinity)).toBe(Infinity);
	});
});
