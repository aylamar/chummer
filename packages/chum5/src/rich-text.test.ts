// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { isRtf, markdownToRtf, rtfToMarkdown, rtfToPlainText } from './rich-text.ts';

/** As the text box of Windows writes it (Riched20), which is what Chummer saves. */
const SAVED = String.raw`{\rtf1\ansi\ansicpg1252\deff0\nouicompat\deflang1033{\fonttbl{\f0\fnil\fcharset0 Segoe UI;}{\f1\fnil\fcharset2 Symbol;}}
{\colortbl ;\red0\green0\blue255;}
{\*\generator Riched20 10.0.19041}\viewkind4\uc1 
\pard\b\f0\fs36 The Ares run\b0\fs18\par
Met \b Mr. Johnson\b0  at the \i Big Rhino\i0 . Pay: 5*2k \{cash\}\par
\par
\pard{\pntext\f1\'B7\tab}{\*\pn\pnlvlblt\pnf1\pnindent0{\pntxtb\'B7}}\fi-360\li720 Caf\'e9 na\u239?ve \u-10179?\u-8703?\par
{\pntext\f1\'B7\tab}Second\par
\pard # not a heading, see {{\field{\*\fldinst{HYPERLINK "https://example.com/a_b"}}{\fldrslt{\ul\cf1 the map}}}}\par
}
`;

describe('rich text from Chummer', () => {
	it('knows rich text from plain text', () => {
		expect(isRtf(SAVED)).toBe(true);
		expect(isRtf('see {\\rtf1')).toBe(false);
		expect(rtfToMarkdown('5 * 3 = #15')).toBe('5 * 3 = #15');
		expect(rtfToPlainText('5 * 3')).toBe('5 * 3');
	});

	it('becomes Markdown', () => {
		expect(rtfToMarkdown(SAVED)).toBe(
			[
				'# The Ares run',
				'Met **Mr. Johnson** at the *Big Rhino*. Pay: 5\\*2k {cash}',
				'',
				'- Café naïve 😁',
				'- Second',
				'\\# not a heading, see [the map](<https://example.com/a_b>)'
			].join('\n')
		);
	});

	it('becomes plain text', () => {
		expect(rtfToPlainText(SAVED)).toBe(
			[
				'The Ares run',
				'Met Mr. Johnson at the Big Rhino. Pay: 5*2k {cash}',
				'',
				'· Café naïve 😁',
				'· Second',
				'# not a heading, see the map'
			].join('\n')
		);
	});
});

describe('Markdown for Chummer', () => {
	it('stays plain without formatting', () => {
		for (const text of ['', 'One line', 'Two\nlines\n\n\nand a {gap}', 'https://example.com'])
			expect(markdownToRtf(text)).toBe(text);
		expect(rtfToPlainText(markdownToRtf('5 \\* 3'))).toBe('5 * 3');
	});

	it.each([
		'# One\n\n## Two\n\n### Three\n\nText',
		'**bold** and *italic* and ~~gone~~ and ***both***',
		'Before\n\n- one\n- **two**\n\nAfter',
		'3. three\n4. four',
		'[the map](<https://example.com/a?b=1>) and <https://example.com>',
		'Ünï 🎲 {x} \\\\ **y**',
		'line one\nline **two**'
	])('comes back the same: %j', (text) => {
		const rtf = markdownToRtf(text);
		expect(isRtf(rtf)).toBe(true);
		expect(/^[\n -~]*$/.test(rtf)).toBe(true);
		expect(rtfToMarkdown(rtf)).toBe(text);
	});

	it('keeps the words of what rich text here does not have', () => {
		const text =
			'> quote\n\n---\n\n`code` ![pic](https://example.com/x.png)\n\n```\na\n b\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |';
		const plain = rtfToPlainText(markdownToRtf(text));
		for (const word of ['quote', '---', 'code', 'pic', 'a\n b', '1\t2'])
			expect(plain).toContain(word);
	});
});
