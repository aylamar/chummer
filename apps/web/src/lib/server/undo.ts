// SPDX-License-Identifier: GPL-3.0-or-later
// What each recently edited character looked like before its latest edit, for "Undo". One process
// serves a self-hosted instance, so memory is enough; a restart only means the last change can no
// longer be taken back in one tap.
import type { Character } from '@chummer/engine';

export class UndoStore {
	private readonly last = new Map<string, { version: number; doc: Character }>();

	/** Keeps the latest change of up to `limit` characters. */
	constructor(private readonly limit = 100) {}

	/** Remember the document that an edit, saved as `version`, replaced. */
	remember(id: string, version: number, doc: Character): void {
		// Deleting first moves the character to the end, so the oldest entry is dropped.
		this.last.delete(id);
		this.last.set(id, { version, doc });
		if (this.last.size > this.limit) this.last.delete(this.last.keys().next().value!);
	}

	/** The document before the edit saved as `version`, unless something changed it since. */
	before(id: string, version: number): Character | undefined {
		const entry = this.last.get(id);
		return entry?.version === version ? entry.doc : undefined;
	}

	forget(id: string): void {
		this.last.delete(id);
	}
}

export const undoStore = new UndoStore();
