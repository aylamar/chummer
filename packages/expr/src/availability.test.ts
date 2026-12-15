// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import {
	formatAvailability,
	needsXPathProcessing,
	parseAvailability,
	standardRound
} from './availability.ts';
import { fixedValuesCount, processFixedValues, splitTopLevel } from './fixed-values.ts';

describe('processFixedValues', () => {
	it('picks the value for the rating', () => {
		expect(processFixedValues('FixedValues(0,0.01,0.02)', 1)).toBe('0');
		expect(processFixedValues('FixedValues(0,0.01,0.02)', 3)).toBe('0.02');
	});

	it('clamps ratings past either end', () => {
		expect(processFixedValues('FixedValues(1,2,3)', 9)).toBe('3');
		expect(processFixedValues('FixedValues(1,2,3)', 0)).toBe('1');
		expect(processFixedValues('FixedValues(1,2,3)', Number.MAX_SAFE_INTEGER)).toBe('3');
	});

	it('ignores commas inside parentheses and handles text around it', () => {
		expect(processFixedValues('FixedValues((1,2),max(3,4))', 2)).toBe('max(3,4)');
		expect(processFixedValues('2 * FixedValues(4,8)F', 2)).toBe('2 * 8F');
		expect(processFixedValues('FixedValues(1,2) + FixedValues(10,20)', 2)).toBe('2 + 20');
		expect(processFixedValues('no fixed values', 2)).toBe('no fixed values');
	});

	it('falls back gracefully on unbalanced input', () => {
		expect(processFixedValues('FixedValues(1,2', 2)).toBe('2');
	});

	it('counts values and splits at the top level', () => {
		expect(fixedValuesCount('FixedValues(1,(2,3),4)R')).toBe(3);
		expect(fixedValuesCount('Rating')).toBe(0);
		expect(splitTopLevel('a,{b,c},[d,e]')).toEqual(['a', '{b,c}', '[d,e]']);
	});
});

describe('parseAvailability', () => {
	it('parses plain numbers', () => {
		expect(parseAvailability('12')).toEqual({ value: 12, suffix: '', addToParent: false });
		expect(parseAvailability('')).toEqual({ value: 0, suffix: '', addToParent: false });
		expect(parseAvailability('-3')).toEqual({ value: 0, suffix: '', addToParent: true });
	});

	it('reads restriction suffixes and parent-relative values', () => {
		expect(parseAvailability('12F')).toEqual({ value: 12, suffix: 'F', addToParent: false });
		expect(parseAvailability('+2')).toEqual({ value: 2, suffix: '', addToParent: true });
		expect(parseAvailability('+4R')).toEqual({ value: 4, suffix: 'R', addToParent: true });
	});

	it('evaluates rating expressions and FixedValues', () => {
		expect(parseAvailability('(Rating * 2)R', 3)).toEqual({
			value: 6,
			suffix: 'R',
			addToParent: false
		});
		expect(parseAvailability('(12 + Rating)F', 2).value).toBe(14);
		expect(parseAvailability('FixedValues(4,8,12)F', 2)).toEqual({
			value: 8,
			suffix: 'F',
			addToParent: false
		});
		expect(parseAvailability('Rating * 1.5', 3).value).toBe(5);
	});

	it('uses the scope for other tokens and adds the bonus', () => {
		expect(parseAvailability('{Rating} + {Bonus}', 2, { Bonus: 3 }).value).toBe(5);
		expect(parseAvailability('{Rating} + X', 2, (n) => (n === 'X' ? 1 : undefined)).value).toBe(3);
		expect(parseAvailability('Rating', 4, undefined, 2).value).toBe(6);
		expect(parseAvailability('8', 0, undefined, -10).value).toBe(0);
	});

	it('falls back to the bonus when evaluation fails', () => {
		expect(parseAvailability('Unknown + 1', 1, undefined, 2).value).toBe(2);
	});

	it('formats like Chummer', () => {
		expect(formatAvailability(parseAvailability('+4R'))).toBe('+4R');
		expect(formatAvailability(parseAvailability('12F'))).toBe('12F');
	});
});

describe('Chummer helpers', () => {
	it('standardRound rounds away from zero', () => {
		expect(standardRound(1.1)).toBe(2);
		expect(standardRound(-1.1)).toBe(-2);
		expect(standardRound(3)).toBe(3);
	});

	it('needsXPathProcessing matches DoesNeedXPathProcessingToBeConvertedToNumber', () => {
		expect(needsXPathProcessing('')).toBe(false);
		expect(needsXPathProcessing('12')).toBe(false);
		expect(needsXPathProcessing('-12')).toBe(false);
		expect(needsXPathProcessing('1e3')).toBe(true);
		expect(needsXPathProcessing('-')).toBe(true);
		expect(needsXPathProcessing('3-1')).toBe(true);
		expect(needsXPathProcessing('12R')).toBe(true);
		expect(needsXPathProcessing('+2')).toBe(true);
		expect(needsXPathProcessing('1..2')).toBe(true);
	});
});
