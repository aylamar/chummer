// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { spendEdge } from './spend-edge.ts';

const refreshAll = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('$app/navigation', () => ({ refreshAll }));
vi.mock('$app/forms', () => ({ deserialize: (text: string) => JSON.parse(text) as unknown }));
const fetcher = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();

beforeEach(() => {
	vi.stubGlobal('fetch', fetcher);
	fetcher.mockResolvedValue(Response.json({ type: 'success' }));
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});
const sent = () => Object.fromEntries(fetcher.mock.calls[0][1].body as FormData);

it('spends one point more than before, then loads the page again', async () => {
	expect(await spendEdge(2)).toBe(true);
	expect(fetcher.mock.calls[0][0]).toBe('?/damage');
	expect(sent()).toEqual({ track: 'edge', from: '2', value: '3' });
	expect(refreshAll).toHaveBeenCalledOnce();
});

it('says whose Edge it is on the GM screen', async () => {
	await spendEdge(0, 'ganger');
	expect(sent()).toEqual({ track: 'edge', from: '0', value: '1', characterId: 'ganger' });
});

it('says so when it was refused or the connection dropped', async () => {
	fetcher.mockResolvedValueOnce(Response.json({ type: 'failure' }));
	expect(await spendEdge(0)).toBe(false);
	fetcher.mockRejectedValueOnce(new Error('offline'));
	expect(await spendEdge(0)).toBe(false);
	expect(refreshAll).not.toHaveBeenCalled();
});
