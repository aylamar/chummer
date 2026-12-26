// SPDX-License-Identifier: GPL-3.0-or-later
// Lets dice pools on the sheet open the page's dice roller. Opening never rolls: the player first
// decides whether to spend Edge.
import { getContext, setContext } from 'svelte';

const KEY = Symbol('dice-roller');

export interface RollRequest {
	/** The pool, or the initiative dice when `initiative` is set. */
	dice: number;
	label: string;
	/** What the number leaves out, such as wounds. */
	note?: string;
	/** The value the dice are added to, for an initiative roll. */
	initiative?: number;
}

export type OpenRoller = (request: RollRequest) => void;

export const setDiceRoller = (open: OpenRoller) => setContext(KEY, open);
export const getDiceRoller = () => getContext<OpenRoller | undefined>(KEY);
