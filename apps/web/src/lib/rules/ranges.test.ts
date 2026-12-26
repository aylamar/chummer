// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { availText, numberText, priceText, ratingsOf } from './ranges.ts';

describe('prices and availability of rated items', () => {
	const three = { min: 1, max: 3 };
	const none = { min: 1, max: 0 };

	it('reads the ratings of a record', () => {
		expect(ratingsOf({ rating: '6' })).toEqual({ min: 1, max: 6 });
		expect(ratingsOf({ rating: '', maxrating: '4', minrating: '2' })).toEqual({ min: 2, max: 4 });
		expect(ratingsOf({})).toEqual({ min: 1, max: 0 });
		expect(ratingsOf({ rating: '{STRMaximum}' })).toEqual({ min: 1, max: undefined });
	});

	it('gives a range where the price depends on the rating', () => {
		expect(priceText('FixedValues(39000,149000,217000)', three)).toBe('39,000 to 217,000¥');
		expect(priceText('Rating * 250', { min: 1, max: 6 })).toBe('250 to 1,500¥');
		expect(priceText('Rating * 250', { min: 1, max: undefined })).toBe('from 250¥');
		expect(priceText('725', none)).toBe('725¥');
		expect(priceText('0', none)).toBe('0¥');
	});

	it('reads prices the buyer picks, and leaves out prices set by another item', () => {
		expect(priceText('Variable(20-100000)', none)).toBe('20 to 100,000¥');
		expect(priceText('Variable(50)', none)).toBe('from 50¥');
		expect(priceText('Weapon Cost * 2', none)).toBe('');
		expect(priceText(undefined, none)).toBe('');
	});

	it('does the same for availability and essence', () => {
		expect(availText('FixedValues(8R,12R,20R)', three)).toBe('8R to 20R');
		expect(availText('4F', none)).toBe('4F');
		expect(availText(undefined, none)).toBe('');
		expect(numberText('FixedValues(2,3,5)', three)).toBe('2 to 5');
		expect(numberText('0.2', none)).toBe('0.2');
	});
});
