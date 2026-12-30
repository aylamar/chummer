// SPDX-License-Identifier: GPL-3.0-or-later
// When a group meets to play: moments in the real world, unlike the in-game days of campaign-dates.ts,
// which have no time zone. Everyone sees them in their own, which only their browser knows.
import { daysBetween } from './campaign-dates.ts';

/** How long a session counts as going on after it starts. */
export const SESSION_MS = 6 * 60 * 60 * 1000;
/** How far ahead one can be planned. It also catches in-game dates. */
export const MAX_YEARS_AHEAD = 2;

/** Such as "Fri, Jan 8, 2027, 7:00 PM EST", in the reader's language and time zone. */
export const sessionTime = (at: string, timeZone?: string, locale?: string) =>
	new Date(at).toLocaleString(locale, {
		timeZone,
		weekday: 'short',
		year: 'numeric',
		month: 'short',
		day: 'numeric',
		hour: 'numeric',
		minute: '2-digit',
		timeZoneName: 'short'
	});

const day = (at: Date, timeZone?: string) => at.toLocaleDateString('en-CA', { timeZone });

/** How far off it is, in days on the reader's own calendar. */
export function sessionAway(at: string, now: Date, timeZone?: string): string {
	const start = new Date(at);
	if (start <= now) return 'Started';
	const days = daysBetween(day(now, timeZone), day(start, timeZone));
	return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`;
}

/** What a date and time field holds for a moment: YYYY-MM-DDTHH:MM on this device's clock. */
export function toField(at: Date): string {
	const two = (n: number) => String(n).padStart(2, '0');
	return (
		`${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}` +
		`T${two(at.getHours())}:${two(at.getMinutes())}`
	);
}

/** The moment that a date and time field stands for on this device's clock; '' while it is empty. */
export function fromField(value: string): string {
	const at = new Date(value);
	return Number.isNaN(at.getTime()) ? '' : at.toISOString();
}

/** The same time of day a week later, also when the clocks change in between. */
export function weekLater(at: string): Date {
	const next = new Date(at);
	next.setDate(next.getDate() + 7);
	return next;
}
