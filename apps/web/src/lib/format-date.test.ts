// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from 'vitest';
import { shortDate, shortDateTime } from './format-date.ts';

it('writes out the month, so that no country reads the day as the month', () => {
	const d = new Date(2026, 11, 29, 15, 8);
	expect(shortDate(d)).toMatch(/2026/);
	expect(shortDate(d)).not.toMatch(/^\d+\/\d+\/\d+$/);
	expect(shortDateTime(d)).toContain('08');
});
