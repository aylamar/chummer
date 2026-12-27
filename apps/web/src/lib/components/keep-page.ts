// SPDX-License-Identifier: GPL-3.0-or-later
// Form submissions that leave the page as it is when they fail. SvelteKit's own handling swaps the
// whole page for its error page, which loses the sheet to one dropped connection.
import type { SubmitFunction } from '$app/forms';

export const NOT_SAVED = 'Not saved. Check your connection and try again.';

export function keepPage(options: {
	/** Before it is sent, with the form's data. */
	start?: (data: FormData) => void;
	/** The answer has been handled, whatever it was. */
	end?: () => void;
	/** Nothing was saved: the server failed or could not be reached. */
	onerror: () => void;
	/** Clear the form's fields after a success. */
	reset?: boolean;
}): SubmitFunction {
	return ({ formData }) => {
		options.start?.(formData);
		return async ({ result, update }) => {
			try {
				if (result.type === 'error') options.onerror();
				// Without `navigate: false` an answer moves to the action's address, which has no `?tab=`.
				else await update({ reset: options.reset ?? true, navigate: false });
			} finally {
				options.end?.();
			}
		};
	};
}
