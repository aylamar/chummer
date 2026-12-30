// SPDX-License-Identifier: GPL-3.0-or-later
// Form submissions that leave the page as it is when they fail. SvelteKit's own handling swaps the
// whole page for its error page, which loses the sheet to one dropped connection.
import type { SubmitFunction } from '$app/forms';
import { keepFocus } from './keep-focus.ts';

export const NOT_SAVED = 'Not saved. Check your connection and try again.';

/** Forms being sent. Checks for changes made elsewhere wait for them (see live.ts). */
export const saving = { count: 0 };

export function keepPage(options: {
	/** Before it is sent, with the form's data. */
	start?: (data: FormData) => void;
	/** It was saved, and the page has been loaded again. */
	done?: () => void;
	/** The answer has been handled, whatever it was. */
	end?: () => void;
	/** Nothing was saved: the server failed or could not be reached. */
	onerror: () => void;
	/** The server refused it, and why. For a form whose page does not show that itself. */
	failed?: (message: string) => void;
	/** Clear the form's fields after a success. */
	reset?: boolean;
}): SubmitFunction {
	return ({ formData }) => {
		options.start?.(formData);
		saving.count++;
		return async ({ result, update }) => {
			try {
				if (result.type === 'error') options.onerror();
				else if (result.type === 'failure' && options.failed)
					options.failed(String(result.data?.message ?? NOT_SAVED));
				else {
					// Without `navigate: false` an answer moves to the action's address, which has no `?tab=`.
					const refocus = keepFocus();
					try {
						await update({ reset: options.reset ?? true, navigate: false });
					} finally {
						refocus();
					}
				}
				if (result.type === 'success') options.done?.();
			} finally {
				saving.count--;
				options.end?.();
			}
		};
	};
}
