// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from 'vitest';
import { formatNumber, nuyen } from './numbers.ts';

it('writes amounts and prices', () => {
	expect([0, 950, 12500, -1234.5, 0.1 + 0.2, 1e6].map(formatNumber)).toEqual([
		'0',
		'950',
		'12,500',
		'-1,234.5',
		'0.3',
		'1,000,000'
	]);
	expect(nuyen(8000)).toBe('8,000¥');
	expect(nuyen(37.5)).toBe('37.5¥');
});
