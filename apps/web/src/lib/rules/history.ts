// SPDX-License-Identifier: GPL-3.0-or-later
// What the history routes answer with, shared by the server and the History tab.
import type { ChangeGroup } from './diff-characters.ts';

export interface HistoryEntry {
	version: number;
	savedAt: string;
	summary: string;
	/** For a restore: when the version it went back to was saved. */
	restoredFrom: string | null;
	/** Who saved it, unless it was the viewer. */
	by: string | null;
}

export interface HistoryPage {
	/** The character's version now. */
	current: number;
	entries: HistoryEntry[];
	/** There are older entries. */
	more: boolean;
}

export interface HistoryDetail {
	/** What the save changed; null for the oldest version kept, which has nothing to compare with. */
	changes: ChangeGroup[] | null;
	/** What restoring the version would change about the character as it is now. */
	restore: ChangeGroup[];
}
