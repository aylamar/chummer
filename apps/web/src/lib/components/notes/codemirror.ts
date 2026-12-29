// SPDX-License-Identifier: GPL-3.0-or-later
// The Markdown editor: CodeMirror showing headings, bold and the like while they are typed. It is
// large, so markdown-editor.svelte loads it when a note is written.
import { defaultKeymap } from '@codemirror/commands';
import { markdown, markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorSelection, EditorState, type StateCommand } from '@codemirror/state';
import { EditorView, keymap, placeholder } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next';
import * as Y from 'yjs';
import type { NoteSession } from './note-session.svelte.ts';

/** Put marks around each selection, or take them away when they are there. */
export const toggleMark =
	(mark: string): StateCommand =>
	({ state, dispatch }) => {
		const n = mark.length;
		const change = state.changeByRange((range) => {
			// Marks around spaces are not formatting.
			const text = state.sliceDoc(range.from, range.to);
			const from = range.from + (text.trim() ? text.length - text.trimStart().length : 0);
			const to = Math.max(from, range.to - (text.trim() ? text.length - text.trimEnd().length : 0));
			const around = (a: number, b: number) => {
				// "*" next to "**" is part of bold, not italics.
				const c = mark[0];
				const run = (at: number, step: number) => {
					let k = 0;
					while (state.sliceDoc(at + (step < 0 ? -1 : 0), at + (step < 0 ? 0 : 1)) === c) {
						k++;
						at += step;
					}
					return k;
				};
				const [left, right] = [run(a, -1), run(b, 1)];
				const has = (k: number) => k >= n && (n > 1 || k !== 2);
				return has(left) && has(right);
			};
			if (around(from, to))
				return {
					changes: [
						{ from: from - n, to: from },
						{ from: to, to: to + n }
					],
					range: EditorSelection.range(from - n, to - n)
				};
			return {
				changes: [
					{ from, insert: mark },
					{ from: to, insert: mark }
				],
				range: EditorSelection.range(from + n, to + n)
			};
		});
		dispatch(state.update(change, { scrollIntoView: true, userEvent: 'input' }));
		return true;
	};

/** What starts a line of each kind. */
const STARTS = /^(\s*)(#{1,6} |[-*+] |\d+[.)] |> )?/;

/** Change what the selected lines start with. `next` gets the present start and the line's number. */
const changeStarts =
	(next: (now: string, i: number) => string): StateCommand =>
	({ state, dispatch }) => {
		const changes = [];
		const seen = new Set<number>();
		for (const { from, to } of state.selection.ranges)
			for (let pos = from; pos <= to;) {
				const line = state.doc.lineAt(pos);
				pos = line.to + 1;
				if (seen.has(line.number)) continue;
				seen.add(line.number);
				const [, space, now = ''] = STARTS.exec(line.text)!;
				const at = line.from + space.length;
				changes.push({ from: at, to: at + now.length, insert: next(now, seen.size) });
			}
		const change = state.changes(changes);
		dispatch(
			state.update({
				changes: change,
				// After what was put in, so that typing goes on behind it.
				selection: state.selection.map(change, 1),
				scrollIntoView: true,
				userEvent: 'input'
			})
		);
		return true;
	};

/** From no heading to a large one, then smaller, then none. */
const heading = changeStarts((now) => ({ '# ': '## ', '## ': '### ', '### ': '' })[now] ?? '# ');
const bullets = changeStarts((now) => (/^[-*+] $/.test(now) ? '' : '- '));
const numbers = changeStarts((now, i) => (/^\d/.test(now) ? '' : `${i}. `));
const quote = changeStarts((now) => (now === '> ' ? '' : '> '));

/** Make the selection a link, with its address selected for typing. */
const link: StateCommand = ({ state, dispatch }) => {
	const change = state.changeByRange(({ from, to }) => {
		const text = state.sliceDoc(from, to);
		const isUrl = /^https?:\/\/\S+$/.test(text);
		const insert = isUrl ? `[](${text})` : `[${text}](https://)`;
		const [a, b] = isUrl ? [1, 1] : text ? [text.length + 3, insert.length - 1] : [1, 1];
		return {
			changes: { from, to, insert },
			range: EditorSelection.range(from + a, from + b)
		};
	});
	dispatch(state.update(change, { scrollIntoView: true, userEvent: 'input' }));
	return true;
};

export const commands = {
	heading,
	bold: toggleMark('**'),
	italic: toggleMark('*'),
	strike: toggleMark('~~'),
	bullets,
	numbers,
	quote,
	link
};
export type CommandName = keyof typeof commands;

const look = HighlightStyle.define([
	{ tag: tags.heading1, fontSize: '1.4em', fontWeight: '700' },
	{ tag: tags.heading2, fontSize: '1.2em', fontWeight: '700' },
	{ tag: tags.heading, fontWeight: '700' },
	{ tag: tags.strong, fontWeight: '700' },
	{ tag: tags.emphasis, fontStyle: 'italic' },
	{ tag: tags.strikethrough, textDecoration: 'line-through' },
	{ tag: tags.monospace, fontFamily: 'ui-monospace, monospace' },
	{ tag: tags.link, color: 'var(--primary)' },
	{ tag: tags.url, color: 'var(--primary)' },
	{ tag: tags.quote, color: 'var(--muted-foreground)' },
	{ tag: tags.processingInstruction, color: 'var(--muted-foreground)', fontWeight: '400' }
]);

const theme = EditorView.theme({
	'&': { color: 'var(--foreground)', backgroundColor: 'transparent' },
	'&.cm-focused': { outline: 'none' },
	'.cm-scroller': { fontFamily: 'inherit', lineHeight: '1.6' },
	'.cm-content': { padding: '0.75rem 0', minHeight: '16rem', caretColor: 'var(--foreground)' },
	'.cm-line': { padding: '0 0.75rem' },
	// The others' names stay in view, not only while pointed at.
	'.cm-ySelectionInfo': { opacity: '0.9', fontFamily: 'inherit', borderRadius: '2px' },
	'.cm-placeholder': { color: 'var(--muted-foreground)' }
});

export function createEditor(options: {
	parent: HTMLElement;
	note: NoteSession;
	label: string;
	/** Ctrl+S or Cmd+S. */
	onsave: () => void;
}): EditorView {
	const bind = (key: string, name: CommandName) => ({ key, run: commands[name] });
	return new EditorView({
		parent: options.parent,
		state: EditorState.create({
			doc: options.note.body,
			extensions: [
				yCollab(options.note.text, options.note.carets, { undoManager: options.note.undo }),
				markdown({ base: markdownLanguage, addKeymap: false }),
				syntaxHighlighting(look),
				theme,
				EditorView.lineWrapping,
				EditorView.contentAttributes.of({
					'aria-label': options.label,
					spellcheck: 'true',
					autocapitalize: 'sentences',
					autocorrect: 'on'
				}),
				placeholder('Write here. Markdown works: # Heading, **bold**, - list'),
				keymap.of([
					{
						key: 'Mod-s',
						preventDefault: true,
						run: () => {
							options.onsave();
							return true;
						}
					},
					bind('Mod-b', 'bold'),
					bind('Mod-i', 'italic'),
					bind('Mod-k', 'link'),
					...markdownKeymap,
					...defaultKeymap,
					...yUndoManagerKeymap
				]),
				EditorView.updateListener.of((u) => {
					if (!u.docChanged && !u.selectionSet && !u.focusChanged) return;
					const { anchor, head } = u.state.selection.main;
					const at = (i: number) =>
						Y.relativePositionToJSON(
							Y.createRelativePositionFromTypeIndex(options.note.text, i)
						) as unknown;
					options.note.moveCursor(u.view.hasFocus ? { anchor: at(anchor), head: at(head) } : null);
				})
			]
		})
	});
}
