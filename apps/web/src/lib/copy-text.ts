// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Copy a text. Resolves to whether it was. Browsers only have the clipboard API on https and
 * localhost, so on a server reached over plain http the older command does it, from a hidden field
 * beside `near`: a sheet keeps the focus inside itself.
 */
export async function copyText(text: string, near: HTMLElement): Promise<boolean> {
	try {
		if (navigator.clipboard) {
			await navigator.clipboard.writeText(text);
			return true;
		}
	} catch {
		// Not allowed here. The older command may be.
	}
	const field = document.createElement('textarea');
	field.value = text;
	field.readOnly = true;
	field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
	near.after(field);
	try {
		field.focus({ preventScroll: true });
		field.select();
		return document.execCommand('copy');
	} catch {
		return false;
	} finally {
		field.remove();
		near.focus({ preventScroll: true });
	}
}
