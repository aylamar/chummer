// SPDX-License-Identifier: GPL-3.0-or-later
//
// A compact, order-preserving JSON form of an XML element. Data records are stored this way so
// that nothing in Chummer's open-ended data (bonus, required, forbidden, nested gear, ...) is lost,
// and typed views read from it with the helpers below.

import type { XElement, XNode } from '@chummer/xml';

export interface XmlNodeJson {
	/** Element name. */
	n: string;
	/** Attributes, when there are any. */
	a?: Record<string, string>;
	/** Text content, when the element has text and no child elements. */
	t?: string;
	/** Child elements, in document order. */
	c?: XmlNodeJson[];
}

/** Convert a DOM element. Text mixed with child elements is kept only when it is not whitespace. */
export function toNodeJson(el: XElement): XmlNodeJson {
	const out: XmlNodeJson = { n: el.name };
	if (el.attrs.length) out.a = Object.fromEntries(el.attrs);
	const kids: XmlNodeJson[] = [];
	let text = '';
	for (const c of el.children as XNode[]) {
		if (c.type === 'element') kids.push(toNodeJson(c));
		else if (c.type === 'text' || c.type === 'cdata') text += c.value;
	}
	if (kids.length) out.c = kids;
	if (text && (!kids.length || text.trim())) out.t = kids.length ? text.trim() : text;
	return out;
}

/** First child with the given name. */
export const childNode = (node: XmlNodeJson | undefined, name: string): XmlNodeJson | undefined =>
	node?.c?.find((c) => c.n === name);

/** All children with the given name. */
export const childNodes = (node: XmlNodeJson | undefined, name: string): XmlNodeJson[] =>
	node?.c?.filter((c) => c.n === name) ?? [];

/** Text of a node (its own text, or the concatenated text of its children). */
export function nodeText(node: XmlNodeJson | undefined): string {
	if (!node) return '';
	if (node.t !== undefined && !node.c) return node.t;
	return (node.t ?? '') + (node.c?.map(nodeText).join('') ?? '');
}

/** Text of the named child, or undefined when the child is missing. */
export function textOf(node: XmlNodeJson | undefined, name: string): string | undefined {
	const c = childNode(node, name);
	return c ? nodeText(c) : undefined;
}

/** Number in the named child, or `fallback` when missing or not a plain number. */
export function numberOf(node: XmlNodeJson | undefined, name: string, fallback = 0): number {
	const t = textOf(node, name)?.trim();
	if (t === undefined || t === '') return fallback;
	const n = Number(t);
	return Number.isFinite(n) ? n : fallback;
}

/** Chummer-style boolean: "True"/"true" or a present empty element. */
export function boolOf(node: XmlNodeJson | undefined, name: string): boolean {
	const c = childNode(node, name);
	if (!c) return false;
	const t = nodeText(c).trim().toLowerCase();
	return t === '' || t === 'true' || t === 'yes';
}

/** Texts of every child named `item` inside the child named `list`, e.g. specs/spec. */
export const listOf = (node: XmlNodeJson | undefined, list: string, item: string): string[] =>
	childNodes(childNode(node, list), item).map(nodeText);

export const attrOf = (node: XmlNodeJson | undefined, name: string): string | undefined =>
	node?.a?.[name];

/**
 * A plain object view for display: leaf children become strings (arrays when repeated), nested
 * elements become objects. Lossy (attribute names are prefixed with @), so use it for display only.
 */
export function toPlain(node: XmlNodeJson): unknown {
	if (!node.c && !node.a) return node.t ?? '';
	const out: Record<string, unknown> = {};
	if (node.a) for (const [k, v] of Object.entries(node.a)) out['@' + k] = v;
	if (node.t) out['#text'] = node.t;
	for (const c of node.c ?? []) {
		const v = toPlain(c);
		if (c.n in out) {
			const prev = out[c.n];
			out[c.n] = Array.isArray(prev) ? [...prev, v] : [prev, v];
		} else out[c.n] = v;
	}
	return out;
}
