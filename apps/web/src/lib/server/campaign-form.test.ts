// SPDX-License-Identifier: GPL-3.0-or-later
import { error, redirect } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import { CampaignError } from './campaign-access.ts';
import { campaignAction, text } from './campaign-form.ts';
import type { Viewer } from './characters.ts';

type Run = (me: Viewer, id: string, form: FormData) => Promise<object | string | void>;

function send(run: Run, user: object | null = { id: 'gm', role: 'user' }) {
	const body = new FormData();
	body.set('name', 'Ares');
	const request = new Request('http://localhost/campaigns/c1', { method: 'POST', body });
	return campaignAction(run)({ locals: { user }, params: { id: 'c1' }, request } as never);
}

const throwing = (e: () => unknown): Run => {
	return () => Promise.reject(e() as Error);
};
const thrown = (f: () => never) => () => {
	try {
		return f();
	} catch (e) {
		return e;
	}
};

describe('campaignAction', () => {
	it('gives the change the user, the campaign and the form, and says what was done', async () => {
		const run: Run = (me, id, form) => Promise.resolve(`${me.id} ${id} ${text(form, 'name')}`);
		expect(await send(run)).toEqual({ done: 'gm c1 Ares' });
	});

	it('answers ok when there is nothing to say, and passes on any other answer', async () => {
		expect(await send(() => Promise.resolve())).toEqual({ ok: true });
		expect(await send(() => Promise.resolve(''))).toEqual({ ok: true });
		expect(await send(() => Promise.resolve({ done: 'a', message: 'b' }))).toEqual({
			done: 'a',
			message: 'b'
		});
	});

	it('turns a refusal into a form failure, and a missing campaign into the error page', async () => {
		expect(await send(throwing(() => new CampaignError('Pick a character.', 409)))).toMatchObject({
			status: 409,
			data: { message: 'Pick a character.' }
		});
		await expect(send(throwing(() => new CampaignError('Gone.', 404)))).rejects.toMatchObject({
			status: 404
		});
	});

	it('lets redirects, errors and crashes through', async () => {
		await expect(send(throwing(thrown(() => redirect(303, '/x'))))).rejects.toMatchObject({
			location: '/x'
		});
		await expect(send(throwing(thrown(() => error(400, 'Bad'))))).rejects.toMatchObject({
			status: 400
		});
		await expect(send(throwing(() => new Error('crash')))).rejects.toThrow('crash');
	});

	it('does not run for someone who is not logged in', async () => {
		let ran = false;
		const run: Run = () => {
			ran = true;
			return Promise.resolve();
		};
		await expect(send(run, null)).rejects.toBeDefined();
		expect(ran).toBe(false);
	});
});
