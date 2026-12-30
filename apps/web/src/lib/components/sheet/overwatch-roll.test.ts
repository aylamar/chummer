// SPDX-License-Identifier: GPL-3.0-or-later
import { OVERWATCH_MAX } from '@chummer/engine';
import { expect, it, vi } from 'vitest';
import { rollOverwatch } from './overwatch-roll.ts';

const dice = vi.hoisted(() => [] as number[]);
vi.mock('#lib/rules/d6.ts', () => ({ d6: () => dice.shift()! }));

const roll = (score: number, ...rolled: number[]) => {
	dice.push(...rolled);
	const button = { value: '' };
	const words = rollOverwatch({ currentTarget: button as unknown as EventTarget }, score);
	return { value: button.value, words };
};

it('adds 2d6 to the score that the button submits, and says what was rolled', () => {
	expect(roll(7, 6, 6)).toEqual({ value: '19', words: 'Rolled 6 + 6: 12 more.' });
	expect(roll(0, 1, 2)).toEqual({ value: '3', words: 'Rolled 1 + 2: 3 more.' });
});

it('stops at the highest score', () => {
	expect(roll(OVERWATCH_MAX - 1, 3, 4).value).toBe(String(OVERWATCH_MAX));
});
