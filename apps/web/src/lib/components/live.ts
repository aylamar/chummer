// SPDX-License-Identifier: GPL-3.0-or-later
// Pages that update by themselves: ask the server every few seconds whether what is shown has been
// changed elsewhere, and load it again when it has. Nothing is asked while the page is hidden.
import { saving } from './keep-page.ts';

export const CHECK_MS = 4_000;
/** The longest wait between checks while the server cannot be reached. */
export const MAX_CHECK_MS = 60_000;

/** Watch until the returned function is called. Start it once the page is in the browser. */
export function watchChanges(options: {
	/** Answers `{ stamp }`, which is different after every change. */
	url: () => string;
	/** The stamp of what the page shows. */
	shown: () => string;
	/** Load the page's data again. */
	refresh: () => Promise<unknown>;
	/** Something is being saved, which will load the page's data itself. */
	busy?: () => boolean;
}): () => void {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let wait = CHECK_MS;
	let checking = false;
	let stopped = false;
	const busy = () => saving.count > 0 || !!options.busy?.();
	const next = () => {
		clearTimeout(timer);
		if (!stopped && !document.hidden) timer = setTimeout(() => void check(), wait);
	};

	async function check() {
		if (checking || stopped) return;
		checking = true;
		clearTimeout(timer);
		try {
			const url = options.url();
			const res = busy() ? undefined : await fetch(url);
			if (res && [401, 403, 404].includes(res.status)) {
				// Logged out, or it is gone or no longer theirs. The next thing they do says so.
				if (url === options.url()) stop();
			} else if (res) {
				// Logged out can also be a redirect to the login page, which is not JSON.
				const { stamp } = (await res.json()) as { stamp?: string };
				if (!res.ok || !stamp) throw new Error(String(res.status));
				wait = CHECK_MS;
				const current = url === options.url() && !busy() && !stopped;
				if (current && stamp !== options.shown()) await options.refresh();
			}
		} catch {
			wait = Math.min(wait * 2, MAX_CHECK_MS);
		} finally {
			checking = false;
			next();
		}
	}

	/** Coming back to the page checks at once. */
	const seen = () => {
		clearTimeout(timer);
		if (document.hidden) return;
		wait = CHECK_MS;
		void check();
	};
	function stop() {
		stopped = true;
		clearTimeout(timer);
		document.removeEventListener('visibilitychange', seen);
	}
	document.addEventListener('visibilitychange', seen);
	next();
	return stop;
}
