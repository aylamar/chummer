// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it, vi } from 'vitest';
import { createsNote, neighbour } from './note-actions.ts';

it('finds where one step up or down is', () => {
	const ids = ['a', 'b', 'c'];
	expect(neighbour(ids, 'b', -1)).toEqual({ before: 'a' });
	expect(neighbour(ids, 'a', 1)).toEqual({ before: 'c' });
	expect(neighbour(ids, 'b', 1)).toEqual({ before: '' });
	expect(neighbour(ids, 'a', -1)).toBeUndefined();
	expect(neighbour(ids, 'c', 1)).toBeUndefined();
	expect(neighbour(ids, 'x', 1)).toBeUndefined();
});

it('hands on the id of a new note, or why there is none', async () => {
	const done = vi.fn();
	const failed = vi.fn();
	const update = vi.fn(() => Promise.resolve());
	const answer = async (result: object) => {
		const after = await createsNote(done, failed)({ formData: new FormData() } as never);
		await (after as (o: object) => Promise<void>)({ result, update });
	};
	await answer({ type: 'success', data: { created: 'n1' } });
	expect(update).toHaveBeenCalled();
	expect(done).toHaveBeenCalledWith('n1');
	await answer({ type: 'failure', data: { message: 'Too many.' } });
	expect(failed).toHaveBeenLastCalledWith('Too many.');
	await answer({ type: 'error' });
	expect(failed.mock.lastCall![0]).toContain('Not saved');
	expect(done).toHaveBeenCalledTimes(1);
});
