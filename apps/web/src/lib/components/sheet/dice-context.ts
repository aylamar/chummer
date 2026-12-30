// SPDX-License-Identifier: GPL-3.0-or-later
// Lets dice pools on the sheet open the page's dice roller. Opening never rolls: the player first
// decides whether to spend Edge.
import type { DiceRoll, Formula, LimitName, PoolPart, SheetWeapon } from '@chummer/engine';
import { getContext, setContext } from 'svelte';

const KEY = Symbol('dice-roller');

/** A limit that is not one of the character's own, such as a weapon's Accuracy. */
export interface NamedLimit {
	name: string;
	value: number;
}

export interface RollRequest {
	/** The pool, or the initiative dice when `initiative` is set. */
	dice: number;
	label: string;
	/** What the number leaves out, such as wounds. */
	note?: string;
	/** The value the dice are added to, for an initiative roll. */
	initiative?: number;
	/** The limit the test most likely has. The player can change it before rolling. */
	limit?: LimitName | NamedLimit;
	/** Hits needed, when the test says. */
	threshold?: number;
	/** What the roll resists: each hit takes one off `value`. */
	resist?: { what: string; value: number };
	/** What adds up to `dice`. */
	parts?: PoolPart[];
	/** How an initiative roll's score and dice add up. */
	formulas?: Formula[];
	/**
	 * Records the result where the roll came from: what the button says, and what it does. `own` is
	 * whether the player rolled real dice.
	 */
	record?: { label: (roll: DiceRoll) => string; run: (roll: DiceRoll, own: boolean) => void };
	/** An attack with a weapon: what it does, and its type and recoil compensation where known. */
	attack?: { damage: string; ap: string; type?: SheetWeapon['type']; rc?: string };
}

export type OpenRoller = (request: RollRequest) => void;

export const setDiceRoller = (open: OpenRoller) => setContext(KEY, open);
export const getDiceRoller = () => getContext<OpenRoller | undefined>(KEY);
