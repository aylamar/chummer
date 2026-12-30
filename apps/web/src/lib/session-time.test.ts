// SPDX-License-Identifier: GPL-3.0-or-later
import { afterAll, beforeAll, expect, it } from 'vitest';
import { fromField, sessionAway, sessionTime, toField, weekLater } from './session-time.ts';

// This device is in New York, where clocks go forward on March 14, 2027.
const before = process.env.TZ;
beforeAll(() => void (process.env.TZ = 'America/New_York'));
afterAll(() => {
	if (before === undefined) delete process.env.TZ;
	else process.env.TZ = before;
});
const at = '2027-01-09T00:00:00.000Z';

it('shows the same moment in each time zone', () => {
	const shown = (zone?: string) => sessionTime(at, zone, 'en-US').replace(/\s/g, ' ');
	expect(shown()).toBe('Fri, Jan 8, 2027, 7:00 PM EST');
	expect(shown('Europe/Berlin')).toBe('Sat, Jan 9, 2027, 1:00 AM GMT+1');
});

it('counts days on the calendar of the reader', () => {
	const away = (now: string, zone?: string) => sessionAway(at, new Date(now), zone);
	expect(away('2027-01-08T05:30:00Z')).toBe('Today');
	expect(away('2027-01-08T05:30:00Z', 'Europe/Berlin')).toBe('Tomorrow');
	expect(away('2027-01-08T04:30:00Z')).toBe('Tomorrow');
	expect(away('2026-12-30T17:00:00Z')).toBe('In 9 days');
	expect(away(at)).toBe('Started');
});

it('reads and fills date and time fields on the clock of this device', () => {
	expect(fromField('2027-01-08T19:00')).toBe(at);
	expect(toField(new Date(at))).toBe('2027-01-08T19:00');
	expect(fromField('')).toBe('');
});

it('keeps the time of day a week later when the clocks change', () => {
	const next = weekLater(fromField('2027-03-12T19:00'));
	expect(toField(next)).toBe('2027-03-19T19:00');
	expect(next.toISOString()).toBe('2027-03-19T23:00:00.000Z');
});
