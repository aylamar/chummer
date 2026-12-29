// SPDX-License-Identifier: GPL-3.0-or-later
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { blocked, forget, hideHint, hint } from './blocked.svelte.ts';

describe('blocked', () => {
	const props = blocked('Needs 7 more karma');
	const matches = vi.fn(() => true);
	const button = { matches } as unknown as HTMLElement;
	const event = (more: object = {}) =>
		({
			currentTarget: button,
			preventDefault: vi.fn(),
			stopPropagation: vi.fn(),
			...more
		}) as never;
	beforeEach(() => hideHint());

	it('answers a press instead of doing anything', () => {
		const e = event() as { preventDefault: () => void; stopPropagation: () => void };
		props.onclick(e as never);
		expect(e.preventDefault).toHaveBeenCalled();
		expect(e.stopPropagation).toHaveBeenCalled();
		expect(hint.shown).toEqual({ text: 'Needs 7 more karma', button });
		props.onblur(event());
		expect(hint.shown).toBeNull();
	});

	it('shows on hover with a mouse, and leaves a finger to the tap', () => {
		props.onpointerenter(event({ pointerType: 'touch' }));
		expect(hint.shown).toBeNull();
		props.onpointerenter(event({ pointerType: 'mouse' }));
		expect(hint.shown).not.toBeNull();
		props.onpointerleave(event({ pointerType: 'touch' }));
		expect(hint.shown).not.toBeNull();
		props.onpointerleave(event({ pointerType: 'mouse' }));
		expect(hint.shown).toBeNull();
	});

	it('shows when the keyboard reaches it', () => {
		matches.mockReturnValueOnce(false);
		props.onfocus(event());
		expect(hint.shown).toBeNull();
		props.onfocus(event());
		expect(hint.shown).not.toBeNull();
	});

	it('goes away with its own button only', () => {
		props.onclick(event());
		const gone = forget(button) as () => void;
		hideHint({} as HTMLElement);
		expect(hint.shown).not.toBeNull();
		gone();
		expect(hint.shown).toBeNull();
	});
});
