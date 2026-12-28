// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import {
	addMonths,
	addUnits,
	daysBetween,
	DEFAULT_START,
	isDate,
	isMonth,
	later,
	longDate,
	mediumDate,
	monthName,
	monthsEnded,
	monthWeeks,
	sheetWeek
} from './campaign-dates.ts';

describe('campaign dates', () => {
	it('counts units, and the months that end between two days', () => {
		expect(addUnits('2077-01-31', 'month', 1)).toBe('2077-02-28');
		expect(addUnits('2077-01-31', 'week', 2)).toBe('2077-02-14');
		expect(addUnits('2077-03-01', 'day', -1)).toBe('2077-02-28');
		expect(daysBetween('2077-02-28', '2077-03-31')).toBe(31);
		expect(monthsEnded('2077-05-01', '2077-05-31')).toEqual([]);
		expect(monthsEnded('2077-05-31', '2077-06-01')).toEqual(['2077-05']);
		expect(monthsEnded('2077-11-15', '2078-02-15')).toEqual(['2077-11', '2077-12', '2078-01']);
		expect(monthsEnded('2077-06-01', '2077-05-01')).toEqual([]);
	});
	it('knows real days from others', () => {
		for (const d of [DEFAULT_START, '2076-02-29', '1999-12-31'])
			expect([d, isDate(d)]).toEqual([d, true]);
		for (const d of [
			'',
			'2077-02-29',
			'2077-13-01',
			'2077-5-1',
			'0077-05-01',
			'9999-01-01',
			'soon'
		])
			expect([d, isDate(d)]).toEqual([d, false]);
		expect([isMonth('2077-05'), isMonth('2077-00'), isMonth('x')]).toEqual([true, false, false]);
	});

	it('moves by a day, week or month', () => {
		expect(later('2077-12-31', 'day')).toBe('2078-01-01');
		expect(later('2077-05-28', 'week')).toBe('2077-06-04');
		expect(later('2077-05-01', 'month')).toBe('2077-06-01');
		expect(later('2077-01-31', 'month')).toBe('2077-02-28');
		expect(later('2080-01-31', 'month')).toBe('2080-02-29');
		expect(addMonths('2077-01-15', -1)).toBe('2076-12-15');
	});

	it('lays out a month in whole weeks from Sunday', () => {
		const may = monthWeeks('2077-05');
		// May 1, 2077 is a Saturday.
		expect(may[0]).toEqual([
			'2077-04-25',
			'2077-04-26',
			'2077-04-27',
			'2077-04-28',
			'2077-04-29',
			'2077-04-30',
			'2077-05-01'
		]);
		expect(may.length).toBe(6);
		expect(may.at(-1)![0]).toBe('2077-05-30');
		// Four weeks exactly, starting on a Sunday.
		expect(monthWeeks('2026-02').length).toBe(4);
	});

	it('writes dates out', () => {
		expect(longDate(DEFAULT_START)).toBe('Saturday, May 1, 2077');
		expect(mediumDate(DEFAULT_START)).toBe('May 1, 2077');
		expect(monthName('2077-05')).toBe('May 2077');
	});

	it('gives the ISO week that the calendar on a sheet uses', () => {
		expect(sheetWeek(DEFAULT_START)).toEqual({ year: 2077, week: 17 });
		// A Friday, in the last week of the year before.
		expect(sheetWeek('2077-01-01')).toEqual({ year: 2076, week: 53 });
		expect(sheetWeek('2077-01-04')).toEqual({ year: 2077, week: 1 });
		expect(sheetWeek('2024-12-30')).toEqual({ year: 2025, week: 1 });
	});
});
