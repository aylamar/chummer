// SPDX-License-Identifier: GPL-3.0-or-later
// Forms that do something to notes, wherever they are on the page.
import type { SubmitFunction } from '$app/forms';
import { keepPage, NOT_SAVED } from '../keep-page.ts';

/** For `use:enhance` on a form that makes a note: hands on its id once the page has it. */
export const createsNote =
	(done: (id: string) => void, failed: (message: string) => void): SubmitFunction =>
	(input) => {
		let id: string | undefined;
		const after = keepPage({
			onerror: () => failed(NOT_SAVED),
			failed,
			done: () => id && done(id)
		})(input) as (o: { result: { type: string; data?: { created?: string } } }) => Promise<void>;
		return (o) => {
			if (o.result.type === 'success') id = (o.result.data as { created?: string })?.created;
			return after(o);
		};
	};

/** Which item to put `id` before to move it one up (-1) or down (1); undefined at the end of the list. */
export function neighbour(
	ids: readonly string[],
	id: string,
	step: -1 | 1
): { before: string } | undefined {
	const at = ids.indexOf(id);
	const to = at + step;
	if (at < 0 || to < 0 || to >= ids.length) return undefined;
	// Moving down is putting it before the one after the next; '' is last.
	return { before: step < 0 ? ids[to] : (ids[to + 1] ?? '') };
}
