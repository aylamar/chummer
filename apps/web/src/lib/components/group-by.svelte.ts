// SPDX-License-Identifier: GPL-3.0-or-later
// What long item lists are grouped by. One choice for every list, kept in this browser.
import type { GroupMode } from './item-groups.ts';

const KEY = 'group-items-by';
export const GROUP_MODES: { id: GroupMode; label: string }[] = [
	{ id: 'type', label: 'Type' },
	{ id: 'legality', label: 'Legality' },
	{ id: 'location', label: 'Location' },
	{ id: 'equipped', label: 'Equipped' }
];

// Only changed in the browser, so nothing is shared between requests on the server.
let mode = $state<GroupMode>('type');

export const groupBy = {
	get mode() {
		return mode;
	},
	/** Bring back the saved choice; call once the page runs in the browser. */
	restore() {
		try {
			const saved = localStorage.getItem(KEY);
			mode = GROUP_MODES.find((m) => m.id === saved)?.id ?? mode;
		} catch {
			// No storage: group by type.
		}
	},
	choose(next: GroupMode) {
		mode = next;
		try {
			localStorage.setItem(KEY, next);
		} catch {
			// No storage: the choice lasts until the page closes.
		}
	}
};
