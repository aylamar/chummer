// SPDX-License-Identifier: GPL-3.0-or-later
// The career calendar: one entry a week of game time, with notes.
// Port of Chummer/Backend/Uniques/CalendarWeek.cs (Year, Week, ModifyWeek),
// Chummer/Backend/Static/Extensions/IntegerExtensions.cs: IsYearLongYear, and the calendar buttons
// of CharacterCareer (cmdAddWeek_Click, cmdEditWeek_Click, cmdDeleteWeek_Click and
// cmdChangeStartWeek_Click).
import type { Character } from './character.ts';

export class CalendarError extends Error {}

export type CalendarCommand =
	/** Add the week after the latest; the first week needs its year and week. */
	| { type: 'addCalendarWeek'; year?: number; week?: number }
	| { type: 'updateCalendarWeek'; id: string; notes: string }
	| { type: 'removeCalendarWeek'; id: string }
	/** Move every week so the earliest falls on this year and week. */
	| { type: 'changeCalendarStart'; year: number; week: number };

/**
 * Whether an ISO 8601 year has 53 weeks. Port of IntegerExtensions.IsYearLongYear.
 * CHUMMER: Chummer counts a leap year long only when 31 December is a Friday, which misses leap
 * years that end on a Thursday (2020); this follows ISO 8601: Thursday, or Friday in a leap year.
 */
export function isLongYear(year: number): boolean {
	if (year === 0) throw new CalendarError('There is no year 0.');
	const div = (n: number) => Math.floor(year / n);
	const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
	const dec31 = (((year + div(4) - div(100) + div(400)) % 7) + 7) % 7;
	return dec31 === 4 || (leap && dec31 === 5);
}

const weeksIn = (year: number) => (isLongYear(year) ? 53 : 52);

/** Port of CalendarWeek.Week's setter: weeks past the year's end roll into the next year. */
export function normalizeWeek(year: number, week: number): { year: number; week: number } {
	let y = year;
	let w = week;
	// CHUMMER: Chummer counts any number of weeks; more than about 190 years of them is a broken file.
	if (Math.abs(w) > 10_000) w = 1;
	while (w < 1) {
		y -= 1;
		if (y === 0) y = -1;
		w += weeksIn(y);
	}
	while (w > weeksIn(y)) {
		w -= weeksIn(y);
		y += 1;
		if (y === 0) y = 1;
	}
	return { year: y, week: w };
}

const order = (a: { year: number; week: number }, b: { year: number; week: number }) =>
	b.year - a.year || b.week - a.week;

/** The calendar, latest week first, as Chummer lists it. */
export const calendarWeeks = (doc: Character) => doc.calendar.toSorted(order);

const whole = (v: unknown, what: string, min: number, max: number) => {
	const n = Number(v);
	if (!Number.isInteger(n) || n < min || n > max)
		throw new CalendarError(`${what} must be a whole number from ${min} to ${max}.`);
	return n;
};

export function applyCalendarCommand(
	doc: Character,
	cmd: CalendarCommand,
	newId: () => string
): void {
	switch (cmd.type) {
		case 'addCalendarWeek': {
			const latest = calendarWeeks(doc)[0];
			const at = latest
				? normalizeWeek(latest.year, latest.week + 1)
				: {
						year: whole(cmd.year, 'Year', 1, 9999),
						week: whole(cmd.week, 'Week', 1, 53)
					};
			if (!latest && at.week > weeksIn(at.year))
				throw new CalendarError(`${at.year} has ${weeksIn(at.year)} weeks.`);
			doc.calendar.push({ id: newId(), year: at.year, month: 0, week: at.week, notes: '' });
			doc.calendar.sort(order);
			return;
		}
		case 'updateCalendarWeek': {
			const w = doc.calendar.find((x) => x.id === cmd.id);
			if (!w) throw new CalendarError('Unknown week.');
			w.notes = String(cmd.notes ?? '').slice(0, 20_000);
			return;
		}
		case 'removeCalendarWeek':
			if (!doc.calendar.some((x) => x.id === cmd.id)) throw new CalendarError('Unknown week.');
			doc.calendar = doc.calendar.filter((x) => x.id !== cmd.id);
			return;
		case 'changeCalendarStart': {
			const start = calendarWeeks(doc).at(-1);
			if (!start) throw new CalendarError('The calendar has no weeks yet.');
			const year = whole(cmd.year, 'Year', 1, 9999);
			const week = whole(cmd.week, 'Week', 1, weeksIn(year));
			// CHUMMER: cmdChangeStartWeek_Click counts the weeks of the wrong years and adds them when
			// moving back as well; this counts the years between and subtracts going back.
			let diff = week - start.week;
			for (let y = Math.min(start.year, year); y < Math.max(start.year, year); y++)
				diff += (year > start.year ? 1 : -1) * weeksIn(y);
			for (const w of doc.calendar) Object.assign(w, normalizeWeek(w.year, w.week + diff));
			doc.calendar.sort(order);
			return;
		}
	}
}
