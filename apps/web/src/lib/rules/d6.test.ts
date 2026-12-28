// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, expect, it, vi } from 'vitest';
import { rollDice, sumDice } from '@chummer/engine';
import { d6 } from './d6.ts';

afterEach(() => vi.restoreAllMocks());
/** Random bytes in this order. */
const bytes = (...list: number[]) =>
	vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
		(array as Uint8Array)[0] = list.shift()!;
		return array;
	});

it('gives every number for the same count of bytes', () => {
	bytes(...Array.from({ length: 252 }, (_, i) => i));
	const counts = [0, 0, 0, 0, 0, 0];
	for (let i = 0; i < 252; i++) counts[d6() - 1]++;
	expect(counts).toEqual([42, 42, 42, 42, 42, 42]);
});

it('draws again for a byte that would favour the low numbers', () => {
	const random = bytes(252, 255, 5);
	expect(d6()).toBe(6);
	expect(random).toHaveBeenCalledTimes(3);
});

it('rolls for the engine', () => {
	expect(rollDice({ dice: 200 }, d6).dice).toHaveLength(200);
	const { total } = sumDice(4, d6);
	expect(total).toBeGreaterThanOrEqual(4);
	expect(total).toBeLessThanOrEqual(24);
});
