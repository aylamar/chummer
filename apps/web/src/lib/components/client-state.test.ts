// SPDX-License-Identifier: GPL-3.0-or-later
// What the pages keep in the browser: the editor's state, actions on the sheet and list grouping.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnyCommand, Sheet, SheetVehicle } from '@chummer/engine';
import { Editor, type EditorState } from './build/editor.svelte.ts';
import { groupBy } from './group-by.svelte.ts';
import { SheetActions } from './sheet/sheet-actions.svelte.ts';
import { saving } from './keep-page.ts';
import { Taps } from './sheet/taps.svelte.ts';

const fetcher = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
beforeEach(() => vi.stubGlobal('fetch', fetcher));
afterEach(() => {
	vi.unstubAllGlobals();
	fetcher.mockReset();
});
/** What the server answers, in turn. */
const answer = (...list: [status: number, body: object][]) => {
	for (const [status, body] of list) fetcher.mockResolvedValueOnce(Response.json(body, { status }));
};
const sent = (call = 0) => JSON.parse(fetcher.mock.calls[call][1].body as string) as unknown;
const rename: AnyCommand = { type: 'setIdentity', field: 'name', value: 'Razor' };
const unreachable = expect.stringContaining('could not be reached') as string;

describe('Editor', () => {
	const state = (version: number, more: object = {}) =>
		({ id: 'c1', version, doc: { v: version }, sheet: {}, ...more }) as unknown as EditorState;
	let editor: Editor;
	beforeEach(() => {
		editor = new Editor(state(1, { settings: { name: 'Standard' } }));
	});

	it('sends the version it has and takes over the answer', async () => {
		answer([
			200,
			state(2, { career: { balances: { karma: 5, nuyen: 0 } }, settings: { name: 'House' } })
		]);
		expect(await editor.send([rename])).toBe(true);
		expect(fetcher.mock.calls[0][0]).toBe('/api/characters/c1/edit');
		expect(sent()).toEqual({ version: 1, commands: [rename] });
		expect(editor).toMatchObject({
			version: 2,
			doc: { v: 2 },
			career: { balances: { karma: 5 } },
			// House rules can change with any edit, and with an undo.
			settings: { name: 'House' },
			saved: true,
			busy: false,
			notice: { text: 'Changed the name.', undo: true }
		});
	});

	it('sends quick edits one after another, each on the version before it', async () => {
		answer([200, state(2)], [200, state(3)]);
		await Promise.all([editor.send([rename]), editor.send([rename])]);
		expect([sent(0), sent(1)]).toMatchObject([{ version: 1 }, { version: 2 }]);
		expect(editor.version).toBe(3);
	});

	it('undoes once, and offers no undo of that or of finishing', async () => {
		answer([200, state(2)], [200, state(3)]);
		await editor.undo();
		expect(sent()).toEqual({ version: 1, commands: [], undo: true });
		expect(editor.notice).toEqual({ text: 'Undone.', undo: false });
		await editor.send([], { roll: 3 });
		expect(sent(1)).toMatchObject({ finish: { roll: 3 } });
		expect(editor.notice).toEqual({ text: 'Saved.', undo: false });
	});

	it('keeps what it had when the server refuses, and works again after', async () => {
		answer(
			[422, { message: 'That change breaks the rules.', problems: ['AGI 13'] }],
			[409, { message: 'Someone else changed it.' }],
			[500, {}],
			[200, state(2)]
		);
		expect(await editor.send([rename])).toBe(false);
		expect(editor).toMatchObject({
			version: 1,
			error: 'That change breaks the rules.',
			problems: ['AGI 13'],
			conflict: false,
			saved: false
		});
		await editor.send([rename]);
		expect(editor).toMatchObject({ conflict: true, problems: [] });
		await editor.send([rename]);
		expect(editor.error).toBe('The change could not be saved.');
		await editor.send([rename]);
		expect(editor).toMatchObject({ version: 2, error: '' });
	});

	it('takes over what was changed elsewhere, after its own edits', async () => {
		answer([200, state(2)], [409, { message: 'Someone else changed it.' }]);
		await Promise.all([editor.send([rename]), editor.adopt(state(2))]);
		// Its own change, loaded once more, is nothing new.
		expect(editor.notice).toEqual({ text: 'Changed the name.', undo: true });
		await editor.send([rename]);
		expect(editor.conflict).toBe(true);
		await editor.adopt(state(3, { settings: { name: 'House' } }));
		expect(editor).toMatchObject({
			version: 3,
			doc: { v: 3 },
			settings: { name: 'House' },
			conflict: false,
			error: expect.stringContaining('was not saved') as string,
			// Undo would take back what the other one did.
			notice: { undo: false }
		});
		await editor.adopt(state(1));
		expect(editor.version).toBe(3);
	});

	it('says when the server cannot be reached', async () => {
		fetcher.mockRejectedValueOnce(new TypeError('offline'));
		expect(await editor.send([rename])).toBe(false);
		expect(editor).toMatchObject({ error: unreachable, busy: false });
	});
});

describe('SheetActions', () => {
	const reload: AnyCommand = { type: 'reloadWeapon', id: 'w1', gearId: 'g1' };
	let version: number;
	const refresh = vi.fn(() => {
		version++;
		return Promise.resolve();
	});
	let actions: SheetActions;
	beforeEach(() => {
		version = 1;
		refresh.mockClear();
		actions = new SheetActions({
			characterId: () => 'c1',
			version: () => version,
			sheet: () => ({ weapons: [{ id: 'w1', name: 'Colt' }] }) as unknown as Sheet,
			refresh
		});
	});

	it('sends the action, loads the sheet again and offers to undo', async () => {
		answer([200, {}], [200, {}]);
		expect(await actions.send(reload)).toBe(true);
		expect(refresh).toHaveBeenCalledOnce();
		expect(actions.notice).toEqual({ text: 'Reloaded Colt.', undo: true });
		expect(await actions.undo()).toBe(true);
		expect(sent(1)).toEqual({ version: 2, commands: [], undo: true });
		expect(actions.notice).toEqual({ text: 'Undone.', undo: false });
	});

	it('tries again on a sheet that changed a moment ago', async () => {
		answer([409, {}], [200, {}]);
		expect(await actions.send(reload)).toBe(true);
		expect([sent(0), sent(1)]).toMatchObject([{ version: 1 }, { version: 2 }]);
	});

	it('does not repeat an undo, which would take back something else', async () => {
		answer([409, { message: 'Someone else changed it.' }]);
		expect(await actions.undo()).toBe(false);
		expect(fetcher).toHaveBeenCalledOnce();
		expect(actions.notice).toEqual({ text: 'Someone else changed it.', undo: false });
	});

	it('ignores a second tap while busy and reports a lost connection', async () => {
		fetcher.mockRejectedValueOnce(new TypeError('offline'));
		const first = actions.send(reload);
		expect(await actions.send(reload)).toBe(false);
		expect(await first).toBe(false);
		expect(fetcher).toHaveBeenCalledOnce();
		expect(actions).toMatchObject({ busy: false, notice: { text: unreachable, undo: false } });
	});

	const van = { id: 'v1', physicalCMFilled: 2, matrixCMFilled: 1 } as SheetVehicle;

	it('shows quick taps on a vehicle at once, and saves the last one after what is under way', async () => {
		answer([200, {}], [200, {}], [200, {}], [200, {}]);
		const firing = actions.send(reload);
		const taps = [3, 4, 5].map((n) => actions.setVehicleDamage('v1', 'physical', n));
		void actions.setVehicleDamage('v1', 'matrix', 2);
		expect(actions.vehicleDamage(van, 'physical')).toBe(5);
		expect(actions.vehicleDamage(van, 'matrix')).toBe(2);
		await firing;
		void actions.setVehicleDamage('v1', 'physical', 6);
		await Promise.all(taps);
		const saved = fetcher.mock.calls.map((_, i) => (sent(i) as { commands: object[] }).commands[0]);
		expect(saved[0]).toEqual(reload);
		expect(saved).toContainEqual({ type: 'setVehicleDamage', id: 'v1', physical: 6 });
		expect(saved.at(-1)).toEqual({ type: 'setVehicleDamage', id: 'v1', matrix: 2 });
		// The sheet, loaded again, has the damage by now.
		expect(actions.vehicleDamage(van, 'physical')).toBe(2);
	});

	it('goes back to the saved vehicle damage when a tap is not saved', async () => {
		fetcher.mockRejectedValueOnce(new TypeError('offline'));
		await actions.setVehicleDamage('v1', 'physical', 3);
		expect(actions.vehicleDamage(van, 'physical')).toBe(2);
		expect(actions.notice).toEqual({ text: unreachable, undo: false });
	});
});

describe('groupBy', () => {
	it('remembers the choice in this browser and ignores unknown ones', () => {
		const store = new Map<string, string>();
		vi.stubGlobal('localStorage', {
			getItem: (k: string) => store.get(k) ?? null,
			setItem: (k: string, v: string) => void store.set(k, v)
		});
		expect(groupBy.mode).toBe('type');
		groupBy.choose('location');
		expect(groupBy.mode).toBe('location');
		const [[key, saved]] = store;
		expect(saved).toBe('location');
		store.set(key, 'equipped');
		groupBy.restore();
		expect(groupBy.mode).toBe('equipped');
		store.set(key, 'colour');
		groupBy.restore();
		expect(groupBy.mode).toBe('equipped');
	});

	it('works without storage', () => {
		vi.stubGlobal('localStorage', undefined);
		groupBy.choose('legality');
		groupBy.restore();
		expect(groupBy.mode).toBe('legality');
	});
});

describe('Taps', () => {
	/** Tap a box; returns how to deliver the answer. */
	const tap = (taps: Taps, value: number) => {
		const formData = new FormData();
		formData.set('value', String(value));
		const answered = taps.submit({ formData } as Parameters<typeof taps.submit>[0]) as (o: {
			result: { type: string };
			update: () => Promise<void>;
		}) => Promise<void>;
		return (type = 'success', update = () => Promise.resolve()) =>
			answered({ result: { type }, update });
	};

	it('shows the last of several quick taps until all are saved', async () => {
		let saved = 0;
		const taps = new Taps(() => saved);
		const first = tap(taps, 1);
		const second = tap(taps, 2);
		expect([taps.shown, saving.count]).toEqual([2, 2]);
		await first('success', () => Promise.resolve(void (saved = 1)));
		expect(taps.shown).toBe(2);
		await second('success', () => Promise.resolve(void (saved = 2)));
		saved = 5;
		expect([taps.shown, taps.failed, saving.count]).toEqual([5, null, 0]);
	});

	it('goes back to what is saved when a tap fails, and offers it again', async () => {
		const taps = new Taps(() => 1);
		await tap(taps, 4)('error');
		expect([taps.shown, taps.failed]).toEqual([1, 4]);
		const again = tap(taps, 4);
		expect(taps.failed).toBeNull();
		await again();
	});
});
