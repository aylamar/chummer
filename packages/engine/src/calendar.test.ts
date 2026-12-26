// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { newCharacter } from './character.ts';
import { applyCalendarCommand, calendarWeeks, isLongYear, normalizeWeek } from './calendar.ts';

describe('calendar (CalendarWeek.cs)', () => {
	it('knows ISO 8601 long years', () => {
		expect([2015, 2020, 2026, 2032, 2080].map(isLongYear)).toEqual([true, true, true, true, false]);
		expect([2021, 2022, 2024, 2025].map(isLongYear)).toEqual([false, false, false, false]);
		expect(() => isLongYear(0)).toThrow();
	});

	it('rolls weeks over the end of a year and back', () => {
		expect(normalizeWeek(2025, 53)).toEqual({ year: 2026, week: 1 });
		expect(normalizeWeek(2026, 53)).toEqual({ year: 2026, week: 53 });
		expect(normalizeWeek(2026, 0)).toEqual({ year: 2025, week: 52 });
		expect(normalizeWeek(2027, -52)).toEqual({ year: 2026, week: 1 });
		expect(normalizeWeek(2026, 1e15)).toEqual({ year: 2026, week: 1 });
	});

	it('adds weeks after the latest, edits, removes and moves the start', () => {
		const doc = newCharacter({
			buildMethod: 'Karma',
			metatype: { name: 'Human', category: 'Metahuman' }
		});
		let n = 0;
		const id = () => `w${++n}`;
		expect(() => applyCalendarCommand(doc, { type: 'addCalendarWeek' }, id)).toThrow();
		expect(() =>
			applyCalendarCommand(doc, { type: 'addCalendarWeek', year: 2081, week: 53 }, id)
		).toThrow('2081 has 52 weeks.');
		applyCalendarCommand(doc, { type: 'addCalendarWeek', year: 2080, week: 51 }, id);
		applyCalendarCommand(doc, { type: 'addCalendarWeek' }, id);
		applyCalendarCommand(doc, { type: 'addCalendarWeek' }, id);
		expect(calendarWeeks(doc).map((w) => [w.year, w.week])).toEqual([
			[2081, 1],
			[2080, 52],
			[2080, 51]
		]);
		applyCalendarCommand(doc, { type: 'updateCalendarWeek', id: 'w2', notes: 'Run on Aztech' }, id);
		expect(doc.calendar.find((w) => w.id === 'w2')!.notes).toBe('Run on Aztech');
		applyCalendarCommand(doc, { type: 'changeCalendarStart', year: 2081, week: 2 }, id);
		expect(calendarWeeks(doc).map((w) => [w.year, w.week])).toEqual([
			[2081, 4],
			[2081, 3],
			[2081, 2]
		]);
		applyCalendarCommand(doc, { type: 'changeCalendarStart', year: 2079, week: 52 }, id);
		expect(calendarWeeks(doc).at(-1)).toMatchObject({ year: 2079, week: 52 });
		expect(calendarWeeks(doc)[0]).toMatchObject({ year: 2080, week: 2 });
		applyCalendarCommand(doc, { type: 'removeCalendarWeek', id: 'w1' }, id);
		expect(doc.calendar).toHaveLength(2);
		expect(() => applyCalendarCommand(doc, { type: 'removeCalendarWeek', id: 'w1' }, id)).toThrow();
		expect(() =>
			applyCalendarCommand(doc, { type: 'updateCalendarWeek', id: 'nope', notes: '' }, id)
		).toThrow();
		doc.calendar = [];
		expect(() =>
			applyCalendarCommand(doc, { type: 'changeCalendarStart', year: 2080, week: 1 }, id)
		).toThrow();
	});
});
