// SPDX-License-Identifier: GPL-3.0-or-later
// When an open page asks for changes, and when it loads itself again.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saving } from './keep-page.ts';
import { CHECK_MS, MAX_CHECK_MS, watchChanges } from './live.ts';

const fetcher = vi.fn<(url: string) => Promise<Response>>();
const refresh = vi.fn(() => Promise.resolve());
let page: EventTarget & { hidden: boolean };
let shown: string;
let id: string;
let busy: boolean;
let stop: () => void;

const show = (hidden: boolean) => {
	page.hidden = hidden;
	page.dispatchEvent(new Event('visibilitychange'));
};
const pass = (ms = CHECK_MS) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal('fetch', fetcher);
	page = Object.assign(new EventTarget(), { hidden: false });
	vi.stubGlobal('document', page);
	[shown, id, busy] = ['1', 'a', false];
	fetcher.mockImplementation(() => Promise.resolve(Response.json({ stamp: '1' })));
	stop = watchChanges({ url: () => `/${id}`, shown: () => shown, busy: () => busy, refresh });
});
afterEach(() => {
	stop();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.resetAllMocks();
	saving.count = 0;
});

describe('watchChanges', () => {
	it('loads the page again only when something changed', async () => {
		await pass();
		expect(fetcher).toHaveBeenCalledExactlyOnceWith('/a');
		expect(refresh).not.toHaveBeenCalled();
		fetcher.mockImplementation(() => Promise.resolve(Response.json({ stamp: '2' })));
		refresh.mockImplementation(() => Promise.resolve(void (shown = '2')));
		await pass();
		await pass();
		expect(refresh).toHaveBeenCalledOnce();
		stop();
		await pass(CHECK_MS * 3);
		expect(fetcher).toHaveBeenCalledTimes(3);
	});

	it('leaves the page alone while it saves something itself', async () => {
		fetcher.mockImplementation(() => Promise.resolve(Response.json({ stamp: '2' })));
		busy = true;
		await pass();
		busy = false;
		saving.count = 1;
		await pass();
		expect(fetcher).not.toHaveBeenCalled();
		// Saving that starts while the answer is on its way counts too.
		saving.count = 0;
		fetcher.mockImplementation(() => {
			busy = true;
			return Promise.resolve(Response.json({ stamp: '2' }));
		});
		await pass();
		expect(refresh).not.toHaveBeenCalled();
	});

	it('ignores an answer about a character that is no longer open', async () => {
		fetcher.mockImplementation(() => {
			id = 'b';
			return Promise.resolve(Response.json({ stamp: '9' }));
		});
		await pass();
		expect(refresh).not.toHaveBeenCalled();
	});

	it('rests while hidden, and checks at once on coming back', async () => {
		show(true);
		await pass(CHECK_MS * 5);
		expect(fetcher).not.toHaveBeenCalled();
		show(false);
		await pass(0);
		expect(fetcher).toHaveBeenCalledOnce();
	});

	it('asks less often while the server fails, and recovers', async () => {
		fetcher.mockImplementation(() => Promise.reject(new TypeError('offline')));
		await pass(CHECK_MS);
		await pass(CHECK_MS);
		expect(fetcher).toHaveBeenCalledOnce();
		await pass(CHECK_MS);
		expect(fetcher).toHaveBeenCalledTimes(2);
		fetcher.mockImplementation(() => Promise.resolve(Response.json({}, { status: 500 })));
		await pass(MAX_CHECK_MS * 5);
		fetcher.mockClear();
		await pass(MAX_CHECK_MS);
		expect(fetcher).toHaveBeenCalledOnce();
		fetcher.mockImplementation(() => Promise.resolve(Response.json({ stamp: '1' })));
		await pass(MAX_CHECK_MS);
		fetcher.mockClear();
		await pass(CHECK_MS);
		expect(fetcher).toHaveBeenCalledOnce();
	});

	it.each([401, 403, 404])('stops once the answer is %i', async (status) => {
		fetcher.mockImplementation(() => Promise.resolve(Response.json({}, { status })));
		await pass(CHECK_MS * 5);
		expect(fetcher).toHaveBeenCalledOnce();
	});
});
