// SPDX-License-Identifier: GPL-3.0-or-later
// A row of the builder's item lists (item-list-section.svelte).
import type { Command, Formula } from '@chummer/engine';

export interface Row {
	id: string;
	name: string;
	detail?: string;
	/** A calculated number of the open row, such as its Essence. */
	explain?: { label: string; value: string | number; formulas: Formula[] };
	/** What it cost to get, such as "350¥" or "7 karma". */
	cost?: string;
	rating?: number;
	maxRating?: number;
	/** How many there are, for things that come in numbers. */
	qty?: number;
	/** Items fitted to this one (accessories, mods). */
	children?: { id: string; name: string; detail?: string; cost?: string }[];
	/** Added by another item: it goes with that item and cannot be removed alone. */
	fixed?: boolean;
	/** A yes/no setting of the item, e.g. prototype transhuman ware. */
	toggle?: {
		label: string;
		on: boolean;
		set: (on: boolean) => Partial<Extract<Command, { type: 'updateItem' }>>;
	};
}
