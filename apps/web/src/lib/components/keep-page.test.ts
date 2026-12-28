// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest';
import { keepPage, NOT_SAVED } from './keep-page.ts';

async function submit(type: 'error' | 'success' | 'failure' | 'redirect') {
	const calls: string[] = [];
	const update = vi.fn(() => {
		calls.push('update');
		return Promise.resolve();
	});
	const handler = await keepPage({
		start: (d) => calls.push(`start ${d.get('value') as string}`),
		end: () => calls.push('end'),
		onerror: () => calls.push('error'),
		reset: false
	})({ formData: new Map([['value', '3']]) } as never);
	await (handler as (a: unknown) => Promise<void>)({ result: { type }, update });
	return { calls, update };
}

describe('keepPage', () => {
	it('leaves the page alone when the server cannot be reached', async () => {
		const { calls } = await submit('error');
		expect(calls).toEqual(['start 3', 'error', 'end']);
	});

	it('handles every answer from the server as SvelteKit does', async () => {
		for (const type of ['success', 'failure', 'redirect'] as const) {
			const { calls, update } = await submit(type);
			expect(calls).toEqual(['start 3', 'update', 'end']);
			expect(update).toHaveBeenCalledWith({ reset: false, navigate: false });
		}
	});

	it('passes on why the server refused, for a form that shows it itself', async () => {
		const said: string[] = [];
		const form = keepPage({ onerror: () => said.push('error'), failed: (m) => said.push(m) });
		const update = vi.fn(() => Promise.resolve());
		const answer = async (result: unknown) => {
			const handler = await form({ formData: new FormData() } as never);
			await (handler as (a: unknown) => Promise<void>)({ result, update });
		};
		await answer({ type: 'failure', data: { message: 'Look again.' } });
		await answer({ type: 'failure' });
		expect(said).toEqual(['Look again.', NOT_SAVED]);
		expect(update).not.toHaveBeenCalled();
		await answer({ type: 'success' });
		expect(update).toHaveBeenCalledOnce();
	});
});
