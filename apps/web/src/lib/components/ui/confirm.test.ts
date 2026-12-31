// SPDX-License-Identifier: GPL-3.0-or-later
import { beforeEach, describe, expect, it, vi } from 'vitest';

const settled = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('./open-panels.ts', () => ({ panels: { settled } }));
const { answer, ask, asked, confirmFirst } = await import('./confirm.svelte.ts');

const question = { title: 'Delete this note?', action: 'Delete note' };

describe('confirmFirst', () => {
	const requestSubmit = vi.fn();
	const preventDefault = vi.fn();
	const button = { form: { requestSubmit } as object | null };
	const click = () => ({ currentTarget: button, preventDefault }) as unknown as MouseEvent;
	beforeEach(() => {
		vi.clearAllMocks();
		button.form = { requestSubmit };
	});

	it('sends the form only on yes', async () => {
		confirmFirst(question).onclick(click());
		expect(preventDefault).toHaveBeenCalled();
		expect(asked.question).toEqual(question);
		await answer(false);
		expect(asked.question).toBeUndefined();
		expect(requestSubmit).not.toHaveBeenCalled();

		confirmFirst(question).onclick(click());
		await answer(true);
		expect(asked.question).toBeUndefined();
		expect(requestSubmit).toHaveBeenCalledExactlyOnceWith(button);
		// A second answer to the same question does nothing.
		await answer(true);
		expect(requestSubmit).toHaveBeenCalledOnce();
	});

	it('waits until the history has settled', async () => {
		let go = () => {};
		settled.mockReturnValueOnce(new Promise<void>((done) => (go = done)));
		confirmFirst(question).onclick(click());
		const done = answer(true);
		await vi.waitFor(() => expect(settled).toHaveBeenCalled());
		expect(requestSubmit).not.toHaveBeenCalled();
		go();
		await done;
		expect(requestSubmit).toHaveBeenCalledOnce();
	});

	it('does nothing when the button has left the page', async () => {
		confirmFirst(question).onclick(click());
		button.form = null;
		await answer(true);
		expect(requestSubmit).not.toHaveBeenCalled();
	});

	it('passes on how many, for a question that asks it', async () => {
		const yes = vi.fn();
		ask({ title: 'Use?', action: 'Use', count: { label: 'How many', max: 5 } }, yes);
		await answer(true, 3);
		expect(yes).toHaveBeenCalledExactlyOnceWith(3);
	});

	it('lets the click through without a question', () => {
		confirmFirst(undefined).onclick(click());
		expect(preventDefault).not.toHaveBeenCalled();
		expect(asked.question).toBeUndefined();
	});

	it('marks the button only when it asks', () => {
		expect(confirmFirst(question)['data-asks']).toBe('');
		expect(confirmFirst(undefined)['data-asks']).toBeUndefined();
	});
});
