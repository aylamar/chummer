// SPDX-License-Identifier: GPL-3.0-or-later
// Chummer's text boxes hold rich text (RTF); notes here are Markdown. This turns one into the other,
// as far as both have it: headings, bold, italics, strikethrough, lists and links.
import MarkdownIt from 'markdown-it';

/** Port of Chummer/Backend/Static/Extensions/StringExtensions.cs: IsRtf */
export const isRtf = (text: string) => /^\s*\{[\\/]rtf1/.test(text);

interface Style {
	bold: boolean;
	italic: boolean;
	strike: boolean;
	/** Half points. */
	size: number;
	/** Characters that stand in for each \u, for readers without Unicode. */
	fallback: number;
	/** Fonts, colours and other parts that are not the text. */
	hidden: boolean;
	/** In the address of a link. */
	address: boolean;
	/** In the bullet or number that starts a list item. */
	marker: boolean;
	link?: string;
}
type Run = Pick<Style, 'bold' | 'italic' | 'strike' | 'size' | 'link'> & { text: string };
interface Paragraph {
	runs: Run[];
	marker?: string;
}

const HIDDEN = new Set(
	'fonttbl colortbl stylesheet info pict object header footer generator listtable listoverridetable pn themedata'.split(
		' '
	)
);
const SYMBOLS: Record<string, string> = {
	tab: '\t',
	line: '\n',
	emdash: '—',
	endash: '–',
	bullet: '•',
	lquote: '‘',
	rquote: '’',
	ldblquote: '“',
	rdblquote: '”'
};
/** Half points of each heading level in what we write, and of ordinary text. */
const HEADINGS = [36, 30, 26];
const BODY = 20;

/** A byte of Windows-1252, which is what Chummer's text box writes \'xx in. */
const decode = (byte: number) => new TextDecoder('windows-1252').decode(Uint8Array.of(byte));

function parseRtf(rtf: string): Paragraph[] {
	const paragraphs: Paragraph[] = [{ runs: [] }];
	const stack: Style[] = [];
	let style: Style = {
		bold: false,
		italic: false,
		strike: false,
		size: BODY,
		fallback: 1,
		hidden: false,
		address: false,
		marker: false
	};
	/** Set by the address of a link, for the text that follows it in the same group. */
	let address = '';
	let skip = 0;

	const add = (text: string) => {
		if (skip > 0) {
			skip--;
			return;
		}
		if (style.address) address += text;
		if (style.hidden || style.address) return;
		const last = paragraphs.at(-1)!;
		if (style.marker) {
			last.marker = (last.marker ?? '') + text;
			return;
		}
		const { bold, italic, strike, size, link } = style;
		const run = last.runs.at(-1);
		if (
			run &&
			run.bold === bold &&
			run.italic === italic &&
			run.strike === strike &&
			run.size === size &&
			run.link === link
		)
			run.text += text;
		else last.runs.push({ bold, italic, strike, size, link, text });
	};

	const token =
		/\\([a-zA-Z]+)(-?\d+)? ?|\\'([0-9a-fA-F]{2})|\\([^a-zA-Z])|([{}])|[\r\n]+|([^\\{}\r\n])/gu;
	for (const [, word, number, hex, symbol, brace, char] of rtf.matchAll(token)) {
		if (brace === '{') stack.push({ ...style });
		else if (brace === '}') {
			style = stack.pop() ?? style;
			skip = 0;
		} else if (hex) add(decode(parseInt(hex, 16)));
		else if (char) add(char);
		else if (symbol) {
			if (symbol === '*') style.hidden = true;
			else if (symbol === '~') add('\u00a0');
			else if ('\\{}'.includes(symbol)) add(symbol);
			else if (symbol === '\n' || symbol === '\r') paragraphs.push({ runs: [] });
		} else if (word) {
			const on = number !== '0';
			if (word === 'b') style.bold = on;
			else if (word === 'i') style.italic = on;
			else if (word === 'strike') style.strike = on;
			else if (word === 'fs') style.size = Number(number);
			else if (word === 'plain')
				Object.assign(style, { bold: false, italic: false, strike: false, size: BODY });
			else if (word === 'uc') style.fallback = Number(number);
			else if (word === 'u') {
				add(String.fromCharCode(Number(number) & 0xffff));
				skip = style.fallback;
			} else if (word === 'par') {
				if (!style.hidden) paragraphs.push({ runs: [] });
			} else if (word === 'pntext' || word === 'listtext') style.marker = true;
			else if (word === 'fldinst') {
				style.address = true;
				address = '';
			} else if (word === 'fldrslt') {
				const url = /HYPERLINK\s+"?([^"\s]+)/.exec(address)?.[1];
				if (url) style.link = url;
			} else if (HIDDEN.has(word)) style.hidden = true;
			else if (Object.hasOwn(SYMBOLS, word)) add(SYMBOLS[word]!);
		}
	}
	return paragraphs;
}

/** The text of a rich text document without its formatting. Other text comes back as it is. */
export function rtfToPlainText(text: string): string {
	if (!isRtf(text)) return text;
	return parseRtf(text)
		.map((p) => (p.marker ? `${p.marker.trim()} ` : '') + p.runs.map((r) => r.text).join(''))
		.join('\n')
		.trimEnd();
}

const escapeText = (s: string) => s.replace(/[\\`*_~[\]<]/g, '\\$&');
/** What would start a heading, quote or list at the beginning of a line. */
const escapeStart = (s: string) =>
	s.replace(/^(\s*)([#>+-])(?=\s|$)/, '$1\\$2').replace(/^(\s*\d+)([.)])(?=\s|$)/, '$1\\$2');

function runToMarkdown(run: Run, heading: boolean): string {
	// The marks have to touch the text: "**bold** next", not "**bold **next".
	const [, before, text, after] = /^(\s*)([^]*?)(\s*)$/.exec(run.text)!;
	if (!text) return run.text;
	let out = run.link && text === run.link ? `<${text}>` : escapeText(text);
	if (run.link && text !== run.link) out = `[${out}](<${run.link.replace(/[<>\\]/g, '\\$&')}>)`;
	if (run.strike) out = `~~${out}~~`;
	if (run.italic) out = `*${out}*`;
	if (run.bold && !heading) out = `**${out}**`;
	return before + out + after;
}

/** Rich text as Markdown. Other text comes back as it is. */
export function rtfToMarkdown(text: string): string {
	if (!isRtf(text)) return text;
	return parseRtf(text)
		.map(({ runs, marker }) => {
			const words = runs.filter((r) => r.text.trim());
			const size = Math.min(...words.map((r) => r.size));
			const level =
				words.length && words.every((r) => r.bold) ? HEADINGS.findIndex((h) => size >= h) + 1 : 0;
			const line = runs.map((r) => runToMarkdown(r, level > 0)).join('');
			if (level) return `${'#'.repeat(level)} ${line.trim()}`;
			if (marker === undefined) return escapeStart(line);
			const number = /^\s*(\d+)/.exec(marker)?.[1];
			return `${number ? `${number}.` : '-'} ${line.trim()}`;
		})
		.join('\n')
		.trimEnd();
}

const md = new MarkdownIt({ breaks: true });
const PLAIN = new Set([
	'paragraph_open',
	'paragraph_close',
	'inline',
	'text',
	'softbreak',
	'hardbreak'
]);

/** Every character outside ASCII as a UTF-16 unit, which Chummer's text box reads back. */
const rtfText = (s: string) =>
	s
		.replace(/[\\{}]/g, '\\$&')
		.replace(/\n/g, '\\line ')
		.replace(/\t/g, '\\tab ')
		.replace(/[^\n -~]/g, (c) =>
			[...Array(c.length).keys()].map((i) => `\\u${(c.charCodeAt(i) << 16) >> 16}?`).join('')
		);

/**
 * Markdown as the rich text Chummer shows. Text without any formatting stays plain, which Chummer
 * reads as well.
 */
export function markdownToRtf(text: string): string {
	const tokens = md.parse(text, {});
	const inline = tokens.flatMap((t) => t.children ?? []);
	if ([...tokens, ...inline].every((t) => PLAIN.has(t.type)) && !text.includes('\\')) return text;

	let out = '';
	const lists: { next?: number }[] = [];
	let marker = '';
	/** Close a paragraph. Blocks outside lists get an empty line between them, as on the page. */
	const end = () => (out += lists.length ? '\\par\n' : '\\par\n\\par\n');
	for (const t of tokens) {
		if (t.type === 'bullet_list_open') lists.push({});
		else if (t.type === 'ordered_list_open') lists.push({ next: Number(t.attrGet('start') ?? 1) });
		else if (t.type.endsWith('_list_close')) {
			lists.pop();
			if (!lists.length) out += '\\par\n';
		} else if (t.type === 'list_item_open') {
			const list = lists.at(-1)!;
			const sign = list.next === undefined ? "\\'95" : `${list.next++}.`;
			const indent = 360 * lists.length;
			marker = `{\\pntext ${sign}\\tab}`;
			out += `\\pard\\fi-360\\li${indent} `;
		} else if (t.type === 'heading_open') {
			const size = HEADINGS[Math.min(Number(t.tag.slice(1)), HEADINGS.length) - 1];
			out += `\\pard\\b\\fs${size} `;
		} else if (t.type === 'heading_close') {
			out += `\\b0\\fs${BODY}`;
			end();
		} else if (t.type === 'paragraph_open') {
			if (!lists.length) out += '\\pard ';
		} else if (t.type === 'paragraph_close') end();
		else if (t.type === 'fence' || t.type === 'code_block') {
			out += `\\pard ${rtfText(t.content.trimEnd())}`;
			end();
		} else if (t.type === 'hr') {
			out += '\\pard ---';
			end();
		} else if (t.type === 'inline') {
			out += marker;
			marker = '';
			for (const c of t.children!) {
				if (c.type === 'strong_open') out += '\\b ';
				else if (c.type === 'strong_close') out += '\\b0 ';
				else if (c.type === 'em_open') out += '\\i ';
				else if (c.type === 'em_close') out += '\\i0 ';
				else if (c.type === 's_open') out += '\\strike ';
				else if (c.type === 's_close') out += '\\strike0 ';
				else if (c.type === 'link_open')
					out += `{\\field{\\*\\fldinst{HYPERLINK "${rtfText(String(c.attrGet('href') ?? ''))}"}}{\\fldrslt{`;
				else if (c.type === 'link_close') out += '}}}';
				else if (c.type === 'softbreak' || c.type === 'hardbreak') out += '\\par\n';
				else out += rtfText(c.content);
			}
		} else if (t.type === 'th_close' || t.type === 'td_close') out += '\\tab ';
		else if (t.type === 'tr_close') out += '\\par\n';
	}
	return `{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\fnil\\fcharset0 Segoe UI;}}\n\\uc1\\f0\\fs${BODY}\n${out.replace(/(\\par\n)+$/, '')}}`;
}
