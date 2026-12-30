// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * After a success SvelteKit takes the focus off whatever has it, as after opening a page. That stops
 * people who have gone on to type in another field while the form was being sent. Returns what puts
 * the focus back.
 */
export function keepFocus() {
	// Unit tests of forms have no page.
	if (typeof document === 'undefined') return () => {};
	let taken: HTMLElement | null = null;
	let left: HTMLElement | null = null;
	const leave = (e: FocusEvent) => {
		left = e.target as HTMLElement;
		// SvelteKit moves the focus to the page in the same go. When a person leaves a field for an
		// empty spot, nothing follows, and the field stays left.
		queueMicrotask(() => (left = null));
	};
	const enter = (e: FocusEvent) => (taken = e.target === document.body ? left : null);
	document.addEventListener('focusout', leave);
	document.addEventListener('focusin', enter);
	return () => {
		document.removeEventListener('focusout', leave);
		document.removeEventListener('focusin', enter);
		if (taken?.isConnected && document.activeElement === document.body)
			taken.focus({ preventScroll: true });
	};
}
