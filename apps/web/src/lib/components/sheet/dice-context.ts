// SPDX-License-Identifier: GPL-3.0-or-later
// Lets dice pools on the sheet open the page's dice roller.
import { getContext, setContext } from 'svelte';

const KEY = Symbol('dice-roller');

export type OpenRoller = (dice: number, label: string) => void;

export const setDiceRoller = (open: OpenRoller) => setContext(KEY, open);
export const getDiceRoller = () => getContext<OpenRoller | undefined>(KEY);
