// SPDX-License-Identifier: GPL-3.0-or-later
import { replaceState } from '$app/navigation';
import { page } from '$app/state';

/**
 * A value in the address, such as `?tab=`. After Back, `page.url` is still the address the page was
 * first opened at, without the tab changes since.
 */
export const inAddress = (name: string) => (page.shallow?.url ?? page.url).searchParams.get(name);

/**
 * After the reader changes tab: keep the tab in the address, so reloading or coming back opens it
 * again, and show the new tab from its top when the old one was scrolled down.
 */
export function onTabChange(tab: string, panel: HTMLElement | undefined) {
	const url = new URL(location.href);
	url.searchParams.set('tab', tab.toLowerCase());
	// The tab the editor was opened from no longer says where Done should go.
	url.searchParams.delete('from');
	url.hash = '';
	void replaceState(url, page.state);
	if (!panel) return;
	const margin = parseFloat(getComputedStyle(panel).scrollMarginTop) || 0;
	if (panel.getBoundingClientRect().top < margin) panel.scrollIntoView({ block: 'start' });
}
