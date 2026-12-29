// SPDX-License-Identifier: GPL-3.0-or-later
// Search as you type, for lists that the server searches by the address's `q`.
import { onDestroy } from 'svelte';
import { SvelteURL } from 'svelte/reactivity';
import { beforeNavigate, goto } from '$app/navigation';
import { page } from '$app/state';

export class LiveSearch {
	/** The field keeps what was typed while older results come in. */
	query = $state('');
	/** The address being loaded, so that a second change made meanwhile adds to the first. */
	private loading: URL | null = null;
	private timer: ReturnType<typeof setTimeout> | undefined;

	/** Create it while the page's component starts. */
	constructor(query: string) {
		this.query = query;
		const stop = () => clearTimeout(this.timer);
		// A search still waiting must not replace the page that someone has just opened.
		beforeNavigate(stop);
		onDestroy(stop);
	}

	/** For the field's `oninput`. */
	soon = () => {
		clearTimeout(this.timer);
		this.timer = setTimeout(() => this.show('q', this.query), 250);
	};

	/** Show the list with another value of one of its filters. */
	show(param: string, value: string) {
		clearTimeout(this.timer);
		const url = new SvelteURL((this.loading ?? page.url).href);
		if (this.query) url.searchParams.set('q', this.query);
		else url.searchParams.delete('q');
		if (value) url.searchParams.set(param, value);
		else url.searchParams.delete(param);
		this.loading = url;
		void goto(url, { replace: true, reset: false }).finally(() => {
			if (this.loading === url) this.loading = null;
		});
	}
}
