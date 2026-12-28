// SPDX-License-Identifier: GPL-3.0-or-later
// The one die behind every roll in the app, in the browser and on the server. What a roll means is up
// to the engine (dice.ts), whose functions take this as their source of numbers.
import type { D6 } from '@chummer/engine';

/** Bytes from here on are drawn again, since 256 does not divide by 6. */
const FAIR = 252;

/** A fair d6 from secure random numbers. */
export const d6: D6 = () => {
	const byte = new Uint8Array(1);
	do crypto.getRandomValues(byte);
	while (byte[0] >= FAIR);
	return (byte[0] % 6) + 1;
};
