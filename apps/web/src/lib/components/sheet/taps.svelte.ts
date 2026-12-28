// SPDX-License-Identifier: GPL-3.0-or-later
// Taps on a damage or Edge tracker: what is shown while they are being saved, and what to offer
// again when one was not. The form also posts what was shown as `from`, so the server can add up
// changes that two people make at the same time.
import { keepPage } from '../keep-page.ts';

export class Taps {
	private waiting = 0;
	private pending = $state<number | null>(null);
	/** What was tapped when it could not be saved. */
	failed = $state<number | null>(null);

	constructor(private readonly saved: () => number) {}

	get shown() {
		return this.pending ?? this.saved();
	}

	readonly submit = keepPage({
		start: (data) => {
			this.failed = null;
			this.pending = Number(data.get('value'));
			this.waiting++;
		},
		onerror: () => (this.failed = this.pending),
		// Quick taps overlap: keep showing the last one until all are saved.
		end: () => {
			if (--this.waiting === 0) this.pending = null;
		},
		reset: false
	});
}
