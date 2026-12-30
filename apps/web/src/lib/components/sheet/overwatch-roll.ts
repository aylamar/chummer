// SPDX-License-Identifier: GPL-3.0-or-later
import { OVERWATCH_MAX, sumDice } from '@chummer/engine';
import { d6 } from '#lib/rules/d6.ts';

/**
 * 15 minutes in the Matrix raise the Overwatch Score by 2d6 (SR5 p. 231). Rolls them when a submit
 * button is clicked and sets what it submits, just before the form does. Returns the roll in words.
 */
export function rollOverwatch(e: { currentTarget: EventTarget | null }, score: number): string {
	const { total, dice } = sumDice(2, d6);
	(e.currentTarget as HTMLButtonElement).value = String(Math.min(OVERWATCH_MAX, score + total));
	return `Rolled ${dice.join(' + ')}: ${total} more.`;
}
