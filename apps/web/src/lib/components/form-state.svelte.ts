// SPDX-License-Identifier: GPL-3.0-or-later
// What a form shows while it is sent: whether it is busy, and why nothing was saved.
import type { SubmitFunction } from '$app/forms';
import { keepPage, NOT_SAVED } from './keep-page.ts';

export class FormState {
	/** It is being sent. */
	busy = $state(false);
	/** Why it was not saved, or ''. */
	problem = $state('');
	/** For `use:enhance`. */
	readonly submit: SubmitFunction;

	constructor(
		options: {
			/** It was saved, and the page has been loaded again. */
			done?: () => void;
			/** The answer has been handled, whatever it was. */
			end?: () => void;
			/** Clear the form's fields after a success. */
			reset?: boolean;
			/** The page shows why the server refused, from its `form`. Otherwise `problem` says so. */
			pageShowsRefusal?: boolean;
		} = {}
	) {
		this.submit = keepPage({
			start: () => {
				this.busy = true;
				this.problem = '';
			},
			onerror: () => (this.problem = NOT_SAVED),
			failed: options.pageShowsRefusal ? undefined : (message) => (this.problem = message),
			done: options.done,
			end: () => {
				this.busy = false;
				options.end?.();
			},
			reset: options.reset ?? false
		});
	}
}
