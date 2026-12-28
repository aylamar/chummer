// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest';
import { FormState } from './form-state.svelte.ts';
import { NOT_SAVED } from './keep-page.ts';

/** Send the form; `answer` gives it the server's answer. */
async function send(form: FormState) {
	const update = vi.fn(() => Promise.resolve());
	const handler = await form.submit({ formData: new FormData() } as never);
	const answer = (result: unknown) =>
		(handler as (a: unknown) => Promise<void>)({ result, update });
	return { answer, update };
}

describe('FormState', () => {
	it('is busy until the answer, then says it was saved and keeps the fields', async () => {
		const calls: string[] = [];
		const form = new FormState({ done: () => calls.push('done'), end: () => calls.push('end') });
		expect(form.busy).toBe(false);
		const { answer, update } = await send(form);
		expect(form.busy).toBe(true);
		await answer({ type: 'success' });
		expect(form.busy).toBe(false);
		expect(form.problem).toBe('');
		expect(calls).toEqual(['done', 'end']);
		expect(update).toHaveBeenCalledWith({ reset: false, navigate: false });
	});

	it('says why it was not saved, until it is sent again', async () => {
		const done = vi.fn();
		const form = new FormState({ done });
		await (await send(form)).answer({ type: 'failure', data: { message: 'Pick a character.' } });
		expect(form.problem).toBe('Pick a character.');
		expect(form.busy).toBe(false);
		const { answer } = await send(form);
		expect(form.problem).toBe('');
		await answer({ type: 'error' });
		expect(form.problem).toBe(NOT_SAVED);
		expect(done).not.toHaveBeenCalled();
	});

	it('leaves a refusal to the page, and clears the fields, when asked to', async () => {
		const form = new FormState({ pageShowsRefusal: true, reset: true });
		const { answer, update } = await send(form);
		await answer({ type: 'failure', data: { message: 'No.' } });
		expect(form.problem).toBe('');
		expect(update).toHaveBeenCalledWith({ reset: true, navigate: false });
	});
});
