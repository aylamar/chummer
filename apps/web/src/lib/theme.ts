// SPDX-License-Identifier: GPL-3.0-or-later
// The light or dark theme. A signed-in user's choice is saved with their account and sent as
// data-theme on <html>. Without one, the choice this browser remembers counts. The script in app.html
// applies either before the first paint.

export const THEMES = ['system', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

export const isTheme = (v: unknown): v is Theme => THEMES.includes(v as Theme);

/** The theme this browser remembers. */
export function deviceTheme(): Theme {
	try {
		const saved = localStorage.getItem('theme');
		return isTheme(saved) ? saved : 'system';
	} catch {
		return 'system'; // No storage: follow the system.
	}
}

export function rememberTheme(theme: Theme) {
	try {
		localStorage.setItem('theme', theme);
	} catch {
		// Private mode: this browser forgets the choice.
	}
	window.__applyTheme?.();
}

/** Show the account's theme, or this browser's own if the account has none. */
export function applyAccountTheme(theme: Theme | null) {
	document.documentElement.dataset.theme = theme ?? '';
	window.__applyTheme?.();
}
