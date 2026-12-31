// SPDX-License-Identifier: GPL-3.0-or-later
// In-game dates of a campaign, as YYYY-MM-DD. They are plain calendar days without a time zone, so
// everything here works in UTC.
import type { Choices } from './settings.ts';

type WeekStart = Choices['weekStart'];

/** Where a campaign starts unless its GM picks another day. */
export const DEFAULT_START = '2077-05-01';

const DAY_MS = 86_400_000;
const at = (date: string) => new Date(`${date}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Whether this is a real day, in the years 1000 to 9000. */
export function isDate(text: string): boolean {
	if (!/^[1-8]\d{3}-\d\d-\d\d$/.test(text)) return false;
	const d = at(text);
	return !Number.isNaN(d.getTime()) && iso(d) === text;
}

/** Whether this is a month as YYYY-MM. */
export const isMonth = (text: string) => isDate(`${text}-01`);

export const addDays = (date: string, days: number) =>
	iso(new Date(at(date).getTime() + days * DAY_MS));

/** The first and last day there is. */
export const FIRST = '1000-01-01';
export const LAST = '8999-12-31';
/** The day itself, or the nearest one inside the calendar. */
export const inside = (day: string) => (isDate(day) ? day : /^[-0]/.test(day) ? FIRST : LAST);

/** The same day some months later, or the last day of a shorter month. */
export function addMonths(date: string, months: number): string {
	const d = at(date);
	const day = d.getUTCDate();
	d.setUTCDate(1);
	d.setUTCMonth(d.getUTCMonth() + months);
	const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
	d.setUTCDate(Math.min(day, last));
	return iso(d);
}

export const UNITS = ['day', 'week', 'month'] as const;
export type Unit = (typeof UNITS)[number];

/** Days from one date to another; negative when the other is earlier. */
export const daysBetween = (from: string, to: string) =>
	Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** A number of days, weeks or months later. */
export const addUnits = (date: string, unit: Unit, n: number) =>
	unit === 'month' ? addMonths(date, n) : addDays(date, unit === 'week' ? 7 * n : n);

/** One day, week or month later. */
export const later = (date: string, unit: Unit) => addUnits(date, unit, 1);

/** The months, as YYYY-MM, that end between two days. */
export function monthsEnded(from: string, to: string): string[] {
	const months: string[] = [];
	for (let m = `${monthOf(from)}-01`; monthOf(m) < monthOf(to); m = addMonths(m, 1))
		months.push(monthOf(m));
	return months;
}

/** What a page that shows a character's time in its campaign compares to notice changes. */
export const timeStamp = (today: string, revision: number) => `${today}:${revision}`;
/**
 * The same for the whole character; `time` is empty outside a campaign. The sheet adds the Overwatch
 * Score, which is not part of the character, for those who see it.
 */
export const characterStamp = (version: number, time: string, overwatch?: number | null) =>
	`${version} ${time}${typeof overwatch === 'number' ? ` ${overwatch}` : ''}`;

export const monthOf = (date: string) => date.slice(0, 7);

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const firstDay = (start: WeekStart) => ({ sunday: 0, monday: 1, saturday: 6 })[start];

/** The names of the days of a week, in order. */
export const weekdays = (start: WeekStart) =>
	WEEKDAYS.map((_, i) => WEEKDAYS[(firstDay(start) + i) % 7]);

/** The weeks of a month, with the days around it that fill them. */
export function monthWeeks(month: string, start: WeekStart = 'sunday'): string[][] {
	const first = `${month}-01`;
	let day = addDays(first, -((at(first).getUTCDay() - firstDay(start) + 7) % 7));
	const weeks: string[][] = [];
	do {
		const from = day;
		weeks.push(Array.from({ length: 7 }, (_, i) => addDays(from, i)));
		day = addDays(day, 7);
	} while (monthOf(day) === month);
	return weeks;
}

const format = (date: string, options: Intl.DateTimeFormatOptions) =>
	at(date).toLocaleDateString('en-US', { timeZone: 'UTC', ...options });

/** Such as "Saturday, May 1, 2077". */
export const longDate = (date: string) => format(date, { dateStyle: 'full' });
/** Such as "May 1, 2077". */
export const mediumDate = (date: string) => format(date, { dateStyle: 'long' });
/** Such as "May 2077". */
export const monthName = (month: string) =>
	format(`${month}-01`, { month: 'long', year: 'numeric' });
/** Whether this is a time of day as HH:MM. */
export const isTime = (text: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(text);
/** Such as "10 PM" or "9:30 AM", for a time as HH:MM. */
export function clock(time: string): string {
	const [h, m] = time.split(':');
	return `${Number(h) % 12 || 12}${m === '00' ? '' : `:${m}`} ${Number(h) < 12 ? 'AM' : 'PM'}`;
}

/** The days of an event, and when it starts. */
export interface EventTime {
	date: string;
	/** Its last day; null when it is over in one. */
	endDate: string | null;
	time: string | null;
}
/** Such as "May 1, 2077 to May 3, 2077, 10 PM"; `day` writes out a date. */
export const eventTime = (e: EventTime, day = mediumDate) =>
	day(e.date) + (e.endDate ? ` to ${day(e.endDate)}` : '') + (e.time ? `, ${clock(e.time)}` : '');
/** Whether an event is on any of the days from one to another. */
export const eventDuring = (e: EventTime, from: string, to = from) =>
	e.date <= to && (e.endDate ?? e.date) >= from;

export const dayOfMonth = (date: string) => Number(date.slice(8));

/** The ISO 8601 year and week, which the calendar on a sheet counts in. */
export function sheetWeek(date: string): { year: number; week: number } {
	// A week belongs to the year of its Thursday.
	const thursday = addDays(date, 3 - ((at(date).getUTCDay() + 6) % 7));
	const year = Number(thursday.slice(0, 4));
	const days = (at(thursday).getTime() - Date.UTC(year, 0, 1)) / DAY_MS;
	return { year, week: Math.floor(days / 7) + 1 };
}
