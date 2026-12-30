// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from 'vitest';
import { scrollRowTo } from './scroll-to.ts';

const at = (left: number, right: number) => ({ getBoundingClientRect: () => ({ left, right }) });
const scrolled = (item: { left: number; right: number } | null, from = 100) => {
	const row = { ...at(0, 390), scrollLeft: from } as unknown as HTMLElement;
	scrollRowTo(row, item && (at(item.left, item.right) as unknown as Element));
	return row.scrollLeft;
};

it('moves the row only as far as the item needs', () => {
	expect(scrolled({ left: 100, right: 200 })).toBe(100);
	expect(scrolled({ left: 360, right: 450 })).toBe(200);
	expect(scrolled({ left: -20, right: 60 })).toBe(40);
	expect(scrolled(null)).toBe(100);
});
