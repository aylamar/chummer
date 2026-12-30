// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { keepFocus } from './keep-focus.ts';

/** As much of a page as focus needs. */
class Field {
	isConnected = true;
	focus = vi.fn(() => (doc.activeElement = this));
}
class Page extends EventTarget {
	body = new Field();
	activeElement = this.body;
	tell(type: 'focusin' | 'focusout', target: Field) {
		this.dispatchEvent(Object.defineProperty(new Event(type), 'target', { value: target }));
	}
	/** The focus leaves whatever has it, and the page itself takes it, as SvelteKit does. */
	reset() {
		this.tell('focusout', this.activeElement);
		this.activeElement = this.body;
		this.tell('focusin', this.body);
	}
}
let doc: Page;
let field: Field;
beforeEach(() => {
	doc = new Page();
	field = new Field();
	doc.activeElement = field;
	vi.stubGlobal('document', doc);
});
afterEach(() => vi.unstubAllGlobals());

it('gives the focus back to the field that had it when the page took it', () => {
	const refocus = keepFocus();
	doc.reset();
	refocus();
	expect(doc.activeElement).toBe(field);
	expect(field.focus).toHaveBeenCalledWith({ preventScroll: true });
});

it('leaves a field alone that its user left, that is gone, or that never lost the focus', async () => {
	let refocus = keepFocus();
	doc.tell('focusout', field);
	doc.activeElement = doc.body;
	await Promise.resolve();
	doc.tell('focusin', doc.body);
	refocus();

	doc.activeElement = field;
	refocus = keepFocus();
	doc.reset();
	field.isConnected = false;
	refocus();

	field.isConnected = true;
	doc.activeElement = field;
	keepFocus()();
	expect(field.focus).not.toHaveBeenCalled();
});

it('does not take the focus from a field that got it since', () => {
	const other = new Field();
	const refocus = keepFocus();
	doc.reset();
	doc.activeElement = other;
	doc.tell('focusin', other);
	refocus();
	expect(doc.activeElement).toBe(other);
});
