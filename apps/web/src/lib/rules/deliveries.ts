// SPDX-License-Identifier: GPL-3.0-or-later
// Gear a character ordered, by the in-game day it arrives. The orders are on the character
// (wishlist.ts of the engine); the campaign knows which day it is.
import type { Character } from '@chummer/engine';

export interface Delivery {
	id: string;
	name: string;
	/** What comes with it, such as the mods of a drone. */
	parts: string[];
	/** The in-game day, as YYYY-MM-DD. */
	arrives: string;
	/** Whether it is that day, or later. */
	arrived: boolean;
}

export const deliveriesOf = (doc: Pick<Character, 'orders'>, today: string): Delivery[] =>
	doc.orders.map(({ id, wishes, arrives }) => {
		const [name, ...parts] = wishes.map(
			(w) => `${w.name}${(w.qty ?? 1) > 1 ? ` ×${w.qty}` : ''}${w.rating ? ` R${w.rating}` : ''}`
		);
		return { id, name, parts, arrives, arrived: arrives <= today };
	});
