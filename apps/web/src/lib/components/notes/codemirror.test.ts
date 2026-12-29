// SPDX-License-Identifier: GPL-3.0-or-later
import { EditorState } from '@codemirror/state';
import { expect, it } from 'vitest';
import { commands, type CommandName } from './codemirror.ts';

/** Runs commands on text in which [ and ] are the selection, and shows it the same way. */
function run(text: string, ...names: CommandName[]) {
	const from = text.indexOf('‹');
	const to = text.indexOf('›') - 1;
	let state = EditorState.create({
		doc: text.replace(/[‹›]/g, ''),
		selection: { anchor: from, head: to }
	});
	for (const name of names) commands[name]({ state, dispatch: (t) => (state = t.state) });
	const { from: a, to: b } = state.selection.main;
	const doc = state.doc.toString();
	return `${doc.slice(0, a)}‹${doc.slice(a, b)}›${doc.slice(b)}`;
}

it('makes text bold and italic, and plain again', () => {
	expect(run('a ‹b› c', 'bold')).toBe('a **‹b›** c');
	expect(run('a ‹b› c', 'bold', 'bold')).toBe('a ‹b› c');
	expect(run('a ‹b› c', 'bold', 'italic')).toBe('a ***‹b›*** c');
	expect(run('a ‹b› c', 'bold', 'italic', 'italic')).toBe('a **‹b›** c');
	expect(run('a ‹b› c', 'bold', 'italic', 'bold')).toBe('a *‹b›* c');
	expect(run('a‹ b ›c', 'strike')).toBe('a ~~‹b›~~ c');
	expect(run('‹›', 'bold')).toBe('**‹›**');
});

it('steps through headings', () => {
	expect(run('x‹›', 'heading')).toBe('# x‹›');
	expect(run('x‹›', 'heading', 'heading')).toBe('## x‹›');
	expect(run('x‹›', 'heading', 'heading', 'heading', 'heading')).toBe('x‹›');
	expect(run('‹›', 'heading')).toBe('# ‹›');
});

it('makes lists and quotes of the selected lines', () => {
	expect(run('‹a\n\n  b›\nc', 'bullets').replace(/[‹›]/g, '')).toBe('- a\n- \n  - b\nc');
	expect(run('‹a\nb›', 'numbers').replace(/[‹›]/g, '')).toBe('1. a\n2. b');
	expect(run('‹a\nb›', 'numbers', 'bullets', 'bullets').replace(/[‹›]/g, '')).toBe('a\nb');
	expect(run('‹a›', 'quote', 'quote')).toBe('‹a›');
	expect(run('‹a›', 'numbers', 'numbers')).toBe('‹a›');
});

it('makes links', () => {
	expect(run('see ‹the map›', 'link')).toBe('see [the map](‹https://›)');
	expect(run('‹https://example.com›', 'link')).toBe('[‹›](https://example.com)');
	expect(run('‹›', 'link')).toBe('[‹›](https://)');
});
