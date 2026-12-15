// SPDX-License-Identifier: GPL-3.0-or-later
//
// A small, order-preserving XML DOM with a parser and serializer. Enough for Chummer's data
// files, custom data packs and .chum5 saves: elements, attributes (in document order), text,
// CDATA and comments. Processing instructions and the XML declaration are dropped; DTDs are
// not supported.

export interface XElement {
	type: 'element';
	name: string;
	/** Attributes in document order. */
	attrs: [string, string][];
	children: XNode[];
	parent: XElement | XDocument | null;
}

export interface XText {
	type: 'text' | 'cdata' | 'comment';
	value: string;
	parent: XElement | null;
}

export interface XDocument {
	type: 'document';
	children: XElement[];
	parent: null;
}

export type XNode = XElement | XText;
export type XParent = XElement | XDocument;

export class XmlParseError extends Error {
	constructor(
		message: string,
		readonly offset: number
	) {
		super(`${message} at offset ${offset}`);
		this.name = 'XmlParseError';
	}
}

const namedEntities: Record<string, string> = {
	lt: '<',
	gt: '>',
	amp: '&',
	quot: '"',
	apos: "'"
};

export function decodeEntities(s: string): string {
	if (!s.includes('&')) return s;
	return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, body: string) => {
		if (body[0] === '#') {
			const code = body[1] === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
			return Number.isFinite(code) ? String.fromCodePoint(code) : m;
		}
		return namedEntities[body] ?? m;
	});
}

export const escapeText = (s: string) =>
	s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
export const escapeAttr = (s: string) => escapeText(s).replaceAll('"', '&quot;');

const isNameChar = (c: number) =>
	(c >= 97 && c <= 122) ||
	(c >= 65 && c <= 90) ||
	(c >= 48 && c <= 57) ||
	c === 95 ||
	c === 45 ||
	c === 46 ||
	c === 58 ||
	c > 127;

export interface ParseOptions {
	/** Keep whitespace-only text nodes between elements. Default false. */
	preserveWhitespace?: boolean;
	/** Keep comments. Default false. */
	keepComments?: boolean;
}

/** Parse an XML string into a document. */
export function parseXml(src: string, options: ParseOptions = {}): XDocument {
	const doc: XDocument = { type: 'document', children: [], parent: null };
	const stack: XParent[] = [doc];
	let i = src.charCodeAt(0) === 0xfeff ? 1 : 0;
	const len = src.length;

	const top = () => stack[stack.length - 1]!;
	const addText = (type: 'text' | 'cdata', value: string) => {
		const parent = top();
		if (parent.type === 'document') {
			if (value.trim()) throw new XmlParseError('Text outside the root element', i);
			return;
		}
		if (type === 'text' && !options.preserveWhitespace && !value.trim()) return;
		parent.children.push({ type, value, parent });
	};

	while (i < len) {
		const lt = src.indexOf('<', i);
		if (lt < 0) {
			addText('text', decodeEntities(src.slice(i)));
			break;
		}
		if (lt > i) addText('text', decodeEntities(src.slice(i, lt)));
		i = lt;

		if (src.startsWith('<!--', i)) {
			const end = src.indexOf('-->', i + 4);
			if (end < 0) throw new XmlParseError('Unclosed comment', i);
			const parent = top();
			if (options.keepComments && parent.type === 'element')
				parent.children.push({ type: 'comment', value: src.slice(i + 4, end), parent });
			i = end + 3;
		} else if (src.startsWith('<![CDATA[', i)) {
			const end = src.indexOf(']]>', i + 9);
			if (end < 0) throw new XmlParseError('Unclosed CDATA section', i);
			addText('cdata', src.slice(i + 9, end));
			i = end + 3;
		} else if (src.startsWith('<?', i)) {
			const end = src.indexOf('?>', i + 2);
			if (end < 0) throw new XmlParseError('Unclosed processing instruction', i);
			i = end + 2;
		} else if (src.startsWith('<!', i)) {
			const end = src.indexOf('>', i + 2);
			if (end < 0) throw new XmlParseError('Unclosed declaration', i);
			i = end + 1;
		} else if (src[i + 1] === '/') {
			let j = i + 2;
			while (j < len && isNameChar(src.charCodeAt(j))) j++;
			const name = src.slice(i + 2, j);
			const gt = src.indexOf('>', j);
			if (gt < 0) throw new XmlParseError('Unclosed end tag', i);
			const open = top();
			if (open.type !== 'element' || open.name !== name)
				throw new XmlParseError(`Unexpected </${name}>`, i);
			stack.pop();
			i = gt + 1;
		} else {
			let j = i + 1;
			while (j < len && isNameChar(src.charCodeAt(j))) j++;
			const name = src.slice(i + 1, j);
			if (!name) throw new XmlParseError('Invalid tag', i);
			const parent = top();
			const el: XElement = { type: 'element', name, attrs: [], children: [], parent };
			// Attributes
			for (;;) {
				while (j < len && /\s/.test(src[j]!)) j++;
				const c = src[j];
				if (c === '>' || c === '/') break;
				if (c === undefined) throw new XmlParseError('Unclosed start tag', i);
				const ns = j;
				while (j < len && isNameChar(src.charCodeAt(j))) j++;
				const an = src.slice(ns, j);
				if (!an) throw new XmlParseError('Invalid attribute', j);
				while (/\s/.test(src[j] ?? '')) j++;
				if (src[j] !== '=') throw new XmlParseError(`Attribute ${an} has no value`, j);
				j++;
				while (/\s/.test(src[j] ?? '')) j++;
				const q = src[j];
				if (q !== '"' && q !== "'") throw new XmlParseError('Unquoted attribute value', j);
				const end = src.indexOf(q, j + 1);
				if (end < 0) throw new XmlParseError('Unclosed attribute value', j);
				el.attrs.push([an, decodeEntities(src.slice(j + 1, end))]);
				j = end + 1;
			}
			if (parent.type === 'document') {
				if (parent.children.length > 0) throw new XmlParseError('Multiple root elements', i);
				parent.children.push(el);
			} else parent.children.push(el);
			if (src[j] === '/') {
				if (src[j + 1] !== '>') throw new XmlParseError('Expected />', j);
				i = j + 2;
			} else {
				stack.push(el);
				i = j + 1;
			}
		}
	}
	if (stack.length > 1) throw new XmlParseError(`Unclosed <${(top() as XElement).name}>`, len);
	if (doc.children.length === 0) throw new XmlParseError('No root element', 0);
	return doc;
}

/** The root element of a document. */
export const rootOf = (doc: XDocument): XElement => doc.children[0]!;

export function getAttr(el: XElement, name: string): string | undefined {
	for (const [k, v] of el.attrs) if (k === name) return v;
	return undefined;
}

export function setAttr(el: XElement, name: string, value: string): void {
	const at = el.attrs.find(([k]) => k === name);
	if (at) at[1] = value;
	else el.attrs.push([name, value]);
}

export function removeAttr(el: XElement, name: string): string | undefined {
	const idx = el.attrs.findIndex(([k]) => k === name);
	if (idx < 0) return undefined;
	return el.attrs.splice(idx, 1)[0]![1];
}

export const elementChildren = (el: XParent): XElement[] =>
	(el.children as XNode[]).filter((c): c is XElement => c.type === 'element');

/** First child element with the given name (like C#'s XmlNode["name"]). */
export function child(el: XParent, name: string): XElement | undefined {
	for (const c of el.children as XNode[]) if (c.type === 'element' && c.name === name) return c;
	return undefined;
}

export const childrenNamed = (el: XParent, name: string): XElement[] =>
	(el.children as XNode[]).filter((c): c is XElement => c.type === 'element' && c.name === name);

/** Concatenated text of all descendant text and CDATA nodes (XPath string-value). */
export function textOf(node: XNode | XDocument): string {
	if (node.type === 'text' || node.type === 'cdata' || node.type === 'comment') return node.value;
	let s = '';
	for (const c of (node as XElement | XDocument).children as XNode[])
		if (c.type !== 'comment') s += textOf(c);
	return s;
}

/** Text of the named child element, or undefined when it is missing. */
export function childText(el: XParent, name: string): string | undefined {
	const c = child(el, name);
	return c ? textOf(c) : undefined;
}

/** Deep copy of a node, detached from any parent. */
export function cloneNode<T extends XNode>(node: T, deep = true): T {
	if (node.type !== 'element') return { ...node, parent: null };
	const el: XElement = {
		type: 'element',
		name: node.name,
		attrs: node.attrs.map(([k, v]) => [k, v]),
		children: [],
		parent: null
	};
	if (deep) {
		for (const c of node.children) {
			const copy = cloneNode(c, true);
			copy.parent = el;
			el.children.push(copy);
		}
	}
	return el as T;
}

export function appendChild(parent: XElement, node: XNode): void {
	if (node.parent && node.parent.type === 'element') removeChild(node.parent, node);
	node.parent = parent;
	parent.children.push(node);
}

export function removeChild(parent: XParent, node: XNode): void {
	const idx = (parent.children as XNode[]).indexOf(node);
	if (idx >= 0) (parent.children as XNode[]).splice(idx, 1);
	node.parent = null;
}

export function replaceChild(parent: XElement, newNode: XNode, oldNode: XNode): void {
	const idx = parent.children.indexOf(oldNode);
	if (idx < 0) return;
	newNode.parent = parent;
	parent.children[idx] = newNode;
	oldNode.parent = null;
}

/** Replace all children with copies of `children` (like setting InnerXml from another node). */
export function setChildren(parent: XElement, children: XNode[]): void {
	for (const c of parent.children) c.parent = null;
	parent.children = children.map((c) => {
		const copy = cloneNode(c, true);
		copy.parent = parent;
		return copy;
	});
}

export function createElement(name: string, text?: string): XElement {
	const el: XElement = { type: 'element', name, attrs: [], children: [], parent: null };
	if (text !== undefined) el.children.push({ type: 'text', value: text, parent: el });
	return el;
}

export interface SerializeOptions {
	/** Indent with this string; omit for compact output. */
	indent?: string;
}

/** Serialize a node or document back to XML text. */
export function serialize(node: XNode | XDocument, options: SerializeOptions = {}): string {
	const out: string[] = [];
	const ind = options.indent;
	const write = (n: XNode, depth: number) => {
		const pad = ind !== undefined ? '\n' + ind.repeat(depth) : '';
		switch (n.type) {
			case 'text':
				out.push(escapeText(n.value));
				return;
			case 'cdata':
				out.push(`<![CDATA[${n.value}]]>`);
				return;
			case 'comment':
				out.push(`${pad}<!--${n.value}-->`);
				return;
		}
		const attrs = n.attrs.map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join('');
		if (n.children.length === 0) {
			out.push(`${pad}<${n.name}${attrs} />`);
			return;
		}
		out.push(`${pad}<${n.name}${attrs}>`);
		const onlyText = n.children.every((c) => c.type === 'text' || c.type === 'cdata');
		for (const c of n.children) write(c, onlyText ? 0 : depth + 1);
		if (!onlyText && ind !== undefined) out.push('\n' + ind.repeat(depth));
		out.push(`</${n.name}>`);
	};
	if (node.type === 'document') node.children.forEach((c) => write(c, 0));
	else write(node, 0);
	const s = out.join('');
	return ind !== undefined ? s.replace(/^\n/, '') : s;
}

/** Serialized children only (like C#'s InnerXml). */
export function innerXml(el: XElement): string {
	return el.children.map((c) => serialize(c)).join('');
}
