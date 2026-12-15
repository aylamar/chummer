// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import {
	appendChild,
	child,
	childText,
	childrenNamed,
	cloneNode,
	createElement,
	decodeEntities,
	elementChildren,
	getAttr,
	innerXml,
	parseXml,
	removeAttr,
	removeChild,
	replaceChild,
	rootOf,
	serialize,
	setAttr,
	setChildren,
	textOf,
	XmlParseError
} from './dom.ts';

const sample = `<?xml version="1.0" encoding="utf-8"?>
<!-- header comment -->
<chummer>
	<qualities>
		<quality id="1" b='x &amp; y'>
			<name>Ambidextrous</name>
			<karma>4</karma>
			<bonus><ambidextrous /></bonus>
			<notes><![CDATA[a < b]]></notes>
			<!-- inner -->
		</quality>
	</qualities>
</chummer>`;

describe('parseXml', () => {
	it('parses elements, attributes, text, CDATA and skips comments and declarations', () => {
		const doc = parseXml(sample);
		const root = rootOf(doc);
		expect(root.name).toBe('chummer');
		const q = child(child(root, 'qualities')!, 'quality')!;
		expect(q.attrs).toEqual([
			['id', '1'],
			['b', 'x & y']
		]);
		expect(childText(q, 'name')).toBe('Ambidextrous');
		expect(childText(q, 'notes')).toBe('a < b');
		expect(child(q, 'bonus')!.children[0]).toMatchObject({ type: 'element', name: 'ambidextrous' });
		expect(elementChildren(q).map((e) => e.name)).toEqual(['name', 'karma', 'bonus', 'notes']);
		expect(childText(q, 'missing')).toBeUndefined();
	});

	it('keeps comments and whitespace on request', () => {
		const doc = parseXml('<a> <b/> <!--c--></a>', { keepComments: true, preserveWhitespace: true });
		const a = rootOf(doc);
		expect(a.children.map((c) => c.type)).toEqual(['text', 'element', 'text', 'comment']);
	});

	it('decodes character references', () => {
		expect(decodeEntities('&#65;&#x42;&lt;&unknown;')).toBe('AB<&unknown;');
		expect(textOf(rootOf(parseXml('<a>&#233;t&#xE9;</a>')))).toBe('été');
	});

	it('handles a byte order mark and DOCTYPE', () => {
		expect(rootOf(parseXml('﻿<!DOCTYPE x><x/>')).name).toBe('x');
	});

	it.each([
		['<a>', /Unclosed <a>/],
		['<a></b>', /Unexpected <\/b>/],
		['<a/><b/>', /Multiple root/],
		['', /No root/],
		['text', /Text outside/],
		['x<a/>', /Text outside/],
		['<a b=c/>', /Unquoted/],
		['<a b/>', /no value/],
		['<a><!-- x</a>', /Unclosed comment/],
		['<a><![CDATA[x</a>', /Unclosed CDATA/],
		['<?x <a/>', /Unclosed processing/],
		['<!x', /Unclosed declaration/],
		['<a b="x/>', /Unclosed attribute/],
		['<a></a', /Unclosed end tag/],
		['<a b="1"', /Unclosed start tag/],
		['<a/ >', /Expected \/>/],
		['< a/>', /Invalid tag/],
		['<a =""/>', /Invalid attribute/]
	])('rejects %s', (src, msg) => {
		expect(() => parseXml(src)).toThrow(XmlParseError);
		expect(() => parseXml(src)).toThrow(msg);
	});
});

describe('serialize', () => {
	it('round-trips compact output with escaping', () => {
		const xml = '<a x="1 &quot;2&quot;"><b>&lt;c&gt; &amp;</b><d /><e><![CDATA[<raw>]]></e></a>';
		expect(serialize(parseXml(xml))).toBe(xml);
	});

	it('indents nested elements and keeps text inline', () => {
		const doc = parseXml('<a><b>1</b><c><d/></c><!--n--></a>', { keepComments: true });
		expect(serialize(doc, { indent: '  ' })).toBe(
			'<a>\n  <b>1</b>\n  <c>\n    <d />\n  </c>\n  <!--n-->\n</a>'
		);
	});

	it('innerXml serializes children only', () => {
		expect(innerXml(rootOf(parseXml('<a><b>1</b>t</a>')))).toBe('<b>1</b>t');
	});
});

describe('mutation helpers', () => {
	it('gets, sets and removes attributes', () => {
		const el = createElement('x');
		expect(getAttr(el, 'a')).toBeUndefined();
		setAttr(el, 'a', '1');
		setAttr(el, 'a', '2');
		expect(el.attrs).toEqual([['a', '2']]);
		expect(removeAttr(el, 'a')).toBe('2');
		expect(removeAttr(el, 'a')).toBeUndefined();
	});

	it('appends, moves, removes and replaces children', () => {
		const a = createElement('a');
		const b = createElement('b');
		const c = createElement('c', 'text');
		appendChild(a, c);
		appendChild(b, c); // moves from a to b
		expect(a.children).toHaveLength(0);
		expect(c.parent).toBe(b);
		const d = createElement('d');
		replaceChild(b, d, c);
		expect(childrenNamed(b, 'd')).toEqual([d]);
		expect(c.parent).toBeNull();
		replaceChild(b, c, createElement('zzz')); // not a child: ignored
		removeChild(b, d);
		expect(b.children).toHaveLength(0);
	});

	it('clones deeply or shallowly and sets children as copies', () => {
		const src = rootOf(parseXml('<a k="v"><b>1</b></a>'));
		const deep = cloneNode(src);
		expect(serialize(deep)).toBe('<a k="v"><b>1</b></a>');
		expect(deep.parent).toBeNull();
		expect(cloneNode(src, false).children).toHaveLength(0);
		const t = createElement('t');
		setChildren(t, src.children);
		expect(serialize(t)).toBe('<t><b>1</b></t>');
		expect(t.children[0]).not.toBe(src.children[0]);
		const text = cloneNode(
			src.children[0]!.type === 'element' ? src.children[0]!.children[0]! : src
		);
		expect(text).toMatchObject({ type: 'text', value: '1', parent: null });
	});
});
