// SPDX-License-Identifier: GPL-3.0-or-later
// Says why a button is greyed out, in a small pop-up: on hover, on keyboard focus and on a tap. The
// pop-up itself, blocked-hint.svelte, is in the root layout.
import type { Attachment } from 'svelte/attachments';

/** Why a button is greyed out. Anything empty means that it is not. */
export type Reason = string | false | null | undefined;

export const hint = $state<{ shown: { text: string; button: HTMLElement } | null }>({
	shown: null
});

export function hideHint(button?: HTMLElement) {
	if (!button || hint.shown?.button === button) hint.shown = null;
}

/**
 * For a button, `{...blocked(reason)}`, after its other attributes. Unlike `disabled`, it leaves the
 * button within reach of the pointer and the keyboard, so that it can answer; pressing it does
 * nothing else.
 */
export function blocked(text: string) {
	const show = (e: Event) => (hint.shown = { text, button: e.currentTarget as HTMLElement });
	const hide = (e: Event) => hideHint(e.currentTarget as HTMLElement);
	return {
		'aria-disabled': true,
		'aria-description': text,
		title: undefined,
		// Keeps a press before the app has started from sending the form (see app.html).
		'data-asks': '',
		onclick: (e: Event) => {
			e.preventDefault();
			e.stopPropagation();
			show(e);
		},
		onpointerenter: (e: PointerEvent) => e.pointerType === 'mouse' && show(e),
		onpointerleave: (e: PointerEvent) => e.pointerType === 'mouse' && hide(e),
		onfocus: (e: Event) =>
			(e.currentTarget as HTMLElement).matches(':focus-visible') ? show(e) : undefined,
		onblur: hide
	} as const;
}

/** Takes the pop-up away with its button, or once the reason no longer holds. */
export const forget: Attachment<HTMLElement> = (button) => () => hideHint(button);
