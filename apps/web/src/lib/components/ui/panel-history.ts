// SPDX-License-Identifier: GPL-3.0-or-later
// Makes the browser's Back button close an open sheet instead of leaving the page. While any sheet
// is open the history has one extra entry for the same address; Back removes it and closes the top
// sheet, and closing the last sheet in another way goes back over it.

export interface PanelHistoryOptions {
	/** Add an entry for the current address, marked as belonging to a sheet. */
	push: () => void;
	back: () => void;
	/** Whether the current entry is a marked one. */
	marked: () => boolean;
	/** Run after sheets that open in the same moment have done so. */
	later: (fn: () => void) => void;
}

export function createPanelHistory(options: PanelHistoryOptions) {
	const open: (() => void)[] = [];
	/** Going back over the entry; the browser reports it a moment later. */
	let leaving = false;
	return {
		/** A sheet opened. Returns what to call when it has closed. */
		opened(close: () => void): () => void {
			open.push(close);
			// One picker often hands over to the next sheet, which then shares its entry.
			if (!options.marked() && !leaving) options.push();
			return () => {
				const i = open.indexOf(close);
				if (i < 0) return;
				open.splice(i, 1);
				options.later(() => {
					// A link followed from the sheet has already left the marked entry.
					if (open.length || leaving || !options.marked()) return;
					leaving = true;
					options.back();
				});
			};
		},
		/** The reader moved through the history. */
		moved() {
			if (options.marked()) return;
			// A sheet opened while the last one's entry was being left gets its own.
			if (leaving) leaving = false;
			else open.pop()?.();
			// Such a sheet, or one that was under the closed one.
			if (open.length) options.push();
		}
	};
}
