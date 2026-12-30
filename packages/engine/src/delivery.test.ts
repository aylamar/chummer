// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from 'vitest';
import { arrivalDay, delivery } from './delivery.ts';

it.each([
	[0, '6 hours', 0],
	[100, '6 hours', 0],
	[101, '1 day', 1],
	[1_000, '1 day', 1],
	[1_001, '2 days', 2],
	[10_000, '2 days', 2],
	[10_001, '1 week', 7],
	[100_000, '1 week', 7],
	[100_001, '1 month', 30]
])('takes longer the more it costs: %i¥ in %s', (price, normal, days) => {
	expect(delivery(price, 1)).toMatchObject({ normal, days });
});

it('is faster with net hits, slower on a tie, and says when to try again', () => {
	expect([2, 3, 7, 8].map((n) => delivery(50_000, n).days)).toEqual([4, 3, 1, 0]);
	expect(delivery(50_000, 0)).toEqual({ normal: '1 week', days: 14, retryDays: 14 });
	expect(delivery(50, 0)).toMatchObject({ days: 0, retryDays: 0 });
	expect(delivery(5000, NaN).days).toBe(4);
	expect(delivery(5000, -2).days).toBe(4);
});

it('knows real days', () => {
	expect(arrivalDay('2076-02-29')).toBe('2076-02-29');
	for (const bad of ['2077-02-29', '2077-13-01', 'x', undefined, 5])
		expect(() => arrivalDay(bad)).toThrow(/Pick the day/);
});
