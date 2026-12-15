// SPDX-License-Identifier: GPL-3.0-or-later
//
// XPath 1.0 over the DOM in dom.ts. Covers what Chummer's code and custom data packs use:
// location paths with the child, attribute, self, parent, ancestor, descendant and following/
// preceding-sibling axes, abbreviations (@, ., .., //), predicates, unions, comparisons with
// node-set semantics, arithmetic and the core function library. Namespaces and variables are
// not supported.

import { type XDocument, type XElement, type XNode, type XParent, textOf } from './dom.ts';

export interface XAttr {
	type: 'attribute';
	name: string;
	value: string;
	owner: XElement;
}

export type XPathNode = XNode | XDocument | XAttr;
export type XPathResult = XPathNode[] | string | number | boolean;

export class XPathError extends Error {
	constructor(
		message: string,
		readonly expression: string
	) {
		super(`${message} in XPath "${expression}"`);
		this.name = 'XPathError';
	}
}

// ---------------------------------------------------------------- lexer

type Tok =
	| { t: 'name'; v: string }
	| { t: 'num'; v: number }
	| { t: 'str'; v: string }
	| { t: 'op'; v: string }
	| { t: 'eof' };

const operatorNames = new Set(['and', 'or', 'div', 'mod']);

function lex(src: string): Tok[] {
	const out: Tok[] = [];
	let i = 0;
	// XPath 1.0 section 3.7: after a token that is not @ :: ( [ , or an operator, `*` means
	// multiply and and/or/div/mod are operators; otherwise they are name tests.
	const operatorTokens = new Set([
		'and',
		'or',
		'div',
		'mod',
		'/',
		'//',
		'|',
		'+',
		'-',
		'=',
		'!=',
		'<',
		'<=',
		'>',
		'>=',
		'@',
		'::',
		'(',
		'[',
		','
	]);
	let lastWasStarNameTest = false;
	const prevAllowsOperator = () => {
		const p = out[out.length - 1];
		if (!p) return false;
		if (p.t !== 'op') return true;
		if (p.v === '*') return lastWasStarNameTest;
		return !operatorTokens.has(p.v);
	};
	while (i < src.length) {
		const c = src[i]!;
		if (/\s/.test(c)) {
			i++;
			continue;
		}
		if (c === '"' || c === "'") {
			const end = src.indexOf(c, i + 1);
			if (end < 0) throw new XPathError('Unclosed string literal', src);
			out.push({ t: 'str', v: src.slice(i + 1, end) });
			i = end + 1;
			continue;
		}
		if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
			const m = /^\d*\.?\d*/.exec(src.slice(i))!;
			out.push({ t: 'num', v: Number(m[0]) });
			i += m[0].length;
			continue;
		}
		const two = src.slice(i, i + 2);
		if (['//', '::', '..', '!=', '<=', '>='].includes(two)) {
			out.push({ t: 'op', v: two });
			i += 2;
			continue;
		}
		if (c === '*') {
			const multiply = prevAllowsOperator();
			out.push({ t: 'op', v: '*' });
			lastWasStarNameTest = !multiply;
			i++;
			continue;
		}
		if ('/[]()@,|.=<>+-$'.includes(c)) {
			out.push({ t: 'op', v: c });
			i++;
			continue;
		}
		const m = /^[A-Za-z_À-￿][\w.\-À-￿]*(:[A-Za-z_][\w.-]*)?/.exec(src.slice(i));
		if (m) {
			let name = m[0];
			// "name-" followed by a digit is subtraction, e.g. Rating-1.
			while (name.endsWith('-') || name.endsWith('.')) name = name.slice(0, -1);
			if (operatorNames.has(name) && prevAllowsOperator()) out.push({ t: 'op', v: name });
			else out.push({ t: 'name', v: name });
			i += name.length;
			continue;
		}
		throw new XPathError(`Unexpected character "${c}"`, src);
	}
	out.push({ t: 'eof' });
	return out;
}

// ---------------------------------------------------------------- AST

type Axis =
	| 'child'
	| 'attribute'
	| 'self'
	| 'parent'
	| 'ancestor'
	| 'ancestor-or-self'
	| 'descendant'
	| 'descendant-or-self'
	| 'following-sibling'
	| 'preceding-sibling';

type NodeTest =
	{ k: 'name'; name: string } | { k: 'any' } | { k: 'text' } | { k: 'node' } | { k: 'comment' };

interface Step {
	axis: Axis;
	test: NodeTest;
	preds: Expr[];
}

type Expr =
	| { k: 'num'; v: number }
	| { k: 'str'; v: string }
	| { k: 'bin'; op: string; l: Expr; r: Expr }
	| { k: 'neg'; e: Expr }
	| { k: 'fn'; name: string; args: Expr[] }
	| { k: 'path'; absolute: boolean; steps: Step[]; base?: Expr; basePreds?: Expr[] };

const axes = new Set<string>([
	'child',
	'attribute',
	'self',
	'parent',
	'ancestor',
	'ancestor-or-self',
	'descendant',
	'descendant-or-self',
	'following-sibling',
	'preceding-sibling'
]);

class Parser {
	private p = 0;
	constructor(
		private readonly toks: Tok[],
		private readonly src: string
	) {}
	private peek(o = 0) {
		return this.toks[this.p + o]!;
	}
	private isOp(v: string, o = 0) {
		const t = this.peek(o);
		return t.t === 'op' && t.v === v;
	}
	private eat(v: string) {
		if (!this.isOp(v)) throw new XPathError(`Expected "${v}"`, this.src);
		this.p++;
	}
	parse(): Expr {
		const e = this.or();
		if (this.peek().t !== 'eof') throw new XPathError('Unexpected trailing input', this.src);
		return e;
	}
	private binary(next: () => Expr, ops: string[]): Expr {
		let l = next();
		for (;;) {
			const t = this.peek();
			if (t.t === 'op' && ops.includes(t.v)) {
				this.p++;
				l = { k: 'bin', op: t.v, l, r: next() };
			} else return l;
		}
	}
	private or = (): Expr => this.binary(this.and, ['or']);
	private and = (): Expr => this.binary(this.eq, ['and']);
	private eq = (): Expr => this.binary(this.rel, ['=', '!=']);
	private rel = (): Expr => this.binary(this.add, ['<', '<=', '>', '>=']);
	private add = (): Expr => this.binary(this.mul, ['+', '-']);
	private mul = (): Expr => this.binary(this.unary, ['*', 'div', 'mod']);
	private unary = (): Expr => {
		if (this.isOp('-')) {
			this.p++;
			return { k: 'neg', e: this.unary() };
		}
		return this.union();
	};
	private union = (): Expr => this.binary(this.pathExpr, ['|']);

	private pathExpr = (): Expr => {
		const t = this.peek();
		const isFilterStart =
			t.t === 'num' ||
			t.t === 'str' ||
			(t.t === 'op' && t.v === '(') ||
			(t.t === 'name' &&
				this.isOp('(', 1) &&
				!['node', 'text', 'comment', 'processing-instruction'].includes(t.v));
		if (isFilterStart) {
			let base = this.primary();
			const preds: Expr[] = [];
			while (this.isOp('[')) preds.push(this.predicate());
			if (this.isOp('/') || this.isOp('//')) {
				const steps = this.relativeSteps();
				return { k: 'path', absolute: false, steps, base, basePreds: preds };
			}
			if (preds.length) base = { k: 'path', absolute: false, steps: [], base, basePreds: preds };
			return base;
		}
		if (this.isOp('/')) {
			this.p++;
			const n = this.peek();
			const startsStep = n.t === 'name' || (n.t === 'op' && ['@', '.', '..', '*'].includes(n.v));
			if (!startsStep) return { k: 'path', absolute: true, steps: [] };
			return { k: 'path', absolute: true, steps: this.steps() };
		}
		if (this.isOp('//')) {
			this.p++;
			return {
				k: 'path',
				absolute: true,
				steps: [{ axis: 'descendant-or-self', test: { k: 'node' }, preds: [] }, ...this.steps()]
			};
		}
		return { k: 'path', absolute: false, steps: this.steps() };
	};

	private relativeSteps(): Step[] {
		const steps: Step[] = [];
		while (this.isOp('/') || this.isOp('//')) {
			if (this.isOp('//'))
				steps.push({ axis: 'descendant-or-self', test: { k: 'node' }, preds: [] });
			this.p++;
			steps.push(this.step());
		}
		return steps;
	}

	private steps(): Step[] {
		const steps = [this.step()];
		steps.push(...this.relativeSteps());
		return steps;
	}

	private step(): Step {
		if (this.isOp('.')) {
			this.p++;
			return { axis: 'self', test: { k: 'node' }, preds: [] };
		}
		if (this.isOp('..')) {
			this.p++;
			return { axis: 'parent', test: { k: 'node' }, preds: [] };
		}
		let axis: Axis = 'child';
		if (this.isOp('@')) {
			this.p++;
			axis = 'attribute';
		} else {
			const t = this.peek();
			if (t.t === 'name' && this.isOp('::', 1)) {
				if (!axes.has(t.v)) throw new XPathError(`Unsupported axis ${t.v}`, this.src);
				axis = t.v as Axis;
				this.p += 2;
			}
		}
		let test: NodeTest;
		const t = this.peek();
		if (t.t === 'op' && t.v === '*') {
			this.p++;
			test = { k: 'any' };
		} else if (t.t === 'name') {
			this.p++;
			if (this.isOp('(') && ['node', 'text', 'comment'].includes(t.v)) {
				this.p++;
				this.eat(')');
				test = { k: t.v as 'node' | 'text' | 'comment' };
			} else test = { k: 'name', name: t.v };
		} else throw new XPathError('Expected a node test', this.src);
		const preds: Expr[] = [];
		while (this.isOp('[')) preds.push(this.predicate());
		return { axis, test, preds };
	}

	private predicate(): Expr {
		this.eat('[');
		const e = this.or();
		this.eat(']');
		return e;
	}

	private primary(): Expr {
		const t = this.peek();
		if (t.t === 'num') {
			this.p++;
			return { k: 'num', v: t.v };
		}
		if (t.t === 'str') {
			this.p++;
			return { k: 'str', v: t.v };
		}
		if (t.t === 'op' && t.v === '(') {
			this.p++;
			const e = this.or();
			this.eat(')');
			return e;
		}
		if (t.t === 'name') {
			this.p++;
			this.eat('(');
			const args: Expr[] = [];
			if (!this.isOp(')')) {
				args.push(this.or());
				while (this.isOp(',')) {
					this.p++;
					args.push(this.or());
				}
			}
			this.eat(')');
			return { k: 'fn', name: t.v, args };
		}
		throw new XPathError('Unexpected token', this.src);
	}
}

// ---------------------------------------------------------------- evaluation

interface Ctx {
	node: XPathNode;
	pos: number;
	size: number;
}

export function stringValue(n: XPathNode): string {
	if (n.type === 'attribute') return n.value;
	return textOf(n);
}

const toStr = (v: XPathResult): string => {
	if (Array.isArray(v)) return v.length ? stringValue(v[0]!) : '';
	if (typeof v === 'boolean') return v ? 'true' : 'false';
	if (typeof v === 'number') {
		if (Number.isNaN(v)) return 'NaN';
		if (Object.is(v, -0)) return '0';
		return String(v);
	}
	return v;
};
const strToNum = (s: string): number => {
	const t = s.trim();
	return /^-?(\d+(\.\d*)?|\.\d+)$/.test(t) ? Number(t) : NaN;
};
const toNum = (v: XPathResult): number => {
	if (typeof v === 'number') return v;
	if (typeof v === 'boolean') return v ? 1 : 0;
	return strToNum(toStr(v));
};
const toBool = (v: XPathResult): boolean => {
	if (Array.isArray(v)) return v.length > 0;
	if (typeof v === 'number') return v !== 0 && !Number.isNaN(v);
	if (typeof v === 'string') return v.length > 0;
	return v;
};

function rootOfNode(n: XPathNode): XPathNode {
	let cur: XPathNode = n.type === 'attribute' ? n.owner : n;
	while (cur.parent) cur = cur.parent;
	return cur;
}

function parentOf(n: XPathNode): XParent | null {
	if (n.type === 'attribute') return n.owner;
	return n.parent;
}

const attrNodes = (el: XElement): XAttr[] =>
	el.attrs.map(([name, value]) => ({ type: 'attribute', name, value, owner: el }));

function* descendants(n: XPathNode): Generator<XPathNode> {
	if (n.type !== 'element' && n.type !== 'document') return;
	for (const c of n.children as XNode[]) {
		yield c;
		yield* descendants(c);
	}
}

function axisNodes(n: XPathNode, axis: Axis): XPathNode[] {
	switch (axis) {
		case 'child':
			return n.type === 'element' || n.type === 'document' ? [...(n.children as XNode[])] : [];
		case 'attribute':
			return n.type === 'element' ? attrNodes(n) : [];
		case 'self':
			return [n];
		case 'parent': {
			const p = parentOf(n);
			return p ? [p] : [];
		}
		case 'ancestor':
		case 'ancestor-or-self': {
			const out: XPathNode[] = axis === 'ancestor-or-self' ? [n] : [];
			let p = parentOf(n);
			while (p) {
				out.push(p);
				p = p.parent;
			}
			return out;
		}
		case 'descendant':
			return [...descendants(n)];
		case 'descendant-or-self':
			return [n, ...descendants(n)];
		case 'following-sibling':
		case 'preceding-sibling': {
			if (n.type === 'attribute' || !n.parent) return [];
			const sibs = n.parent.children as XNode[];
			const idx = sibs.indexOf(n as XNode);
			return axis === 'following-sibling' ? sibs.slice(idx + 1) : sibs.slice(0, idx).reverse();
		}
	}
}

function matches(n: XPathNode, test: NodeTest, axis: Axis): boolean {
	switch (test.k) {
		case 'node':
			return true;
		case 'text':
			return n.type === 'text' || n.type === 'cdata';
		case 'comment':
			return n.type === 'comment';
		case 'any':
			return axis === 'attribute' ? n.type === 'attribute' : n.type === 'element';
		case 'name':
			if (axis === 'attribute') return n.type === 'attribute' && n.name === test.name;
			return n.type === 'element' && n.name === test.name;
	}
}

/** Document order for de-duplicated node-set results. */
function docOrder(nodes: XPathNode[]): XPathNode[] {
	if (nodes.length < 2) return nodes;
	const unique = [...new Set(nodes)];
	if (unique.length < 2) return unique;
	const root = rootOfNode(unique[0]!);
	const order = new Map<XPathNode, number>();
	let i = 0;
	const walk = (n: XPathNode) => {
		order.set(n, i++);
		if (n.type === 'element') for (const a of n.attrs) void a;
		if (n.type === 'element' || n.type === 'document')
			for (const c of n.children as XNode[]) walk(c);
	};
	walk(root);
	const key = (n: XPathNode) =>
		n.type === 'attribute'
			? (order.get(n.owner) ?? 0) + 0.5 + n.owner.attrs.findIndex(([k]) => k === n.name) / 1000
			: (order.get(n) ?? 0);
	return unique.sort((a, b) => key(a) - key(b));
}

function applyPreds(nodes: XPathNode[], preds: Expr[], reverse: boolean, src: string): XPathNode[] {
	let cur = nodes;
	for (const pred of preds) {
		const size = cur.length;
		cur = cur.filter((node, idx) => {
			const pos = idx + 1;
			const v = evalExpr(pred, { node, pos, size }, src);
			return typeof v === 'number' ? v === pos : toBool(v);
		});
	}
	void reverse;
	return cur;
}

function evalSteps(start: XPathNode[], steps: Step[], src: string): XPathNode[] {
	let cur = start;
	for (const step of steps) {
		const next: XPathNode[] = [];
		const seen = new Set<XPathNode>();
		const reverse = step.axis.startsWith('ancestor') || step.axis === 'preceding-sibling';
		for (const n of cur) {
			let found = axisNodes(n, step.axis).filter((c) => matches(c, step.test, step.axis));
			found = applyPreds(found, step.preds, reverse, src);
			for (const f of found) {
				// Attribute nodes are created per lookup, so de-duplicate them by owner and name.
				if (f.type === 'attribute') {
					if (
						![...seen].some(
							(s) => s.type === 'attribute' && s.owner === f.owner && s.name === f.name
						)
					) {
						seen.add(f);
						next.push(f);
					}
				} else if (!seen.has(f)) {
					seen.add(f);
					next.push(f);
				}
			}
		}
		cur = cur.length > 1 || reverse ? docOrder(next) : next;
	}
	return cur;
}

function compareValues(op: string, a: XPathResult, b: XPathResult): boolean {
	const aSet = Array.isArray(a);
	const bSet = Array.isArray(b);
	if (aSet && bSet) {
		const bs = b.map(stringValue);
		return a.some((x) => bs.some((y) => compareAtoms(op, stringValue(x), y)));
	}
	if (aSet || bSet) {
		const set = (aSet ? a : b) as XPathNode[];
		const other = aSet ? b : a;
		if (typeof other === 'boolean')
			return compareAtoms(op, aSet ? toBool(a) : other, aSet ? other : toBool(b));
		return set.some((n) => {
			const sv: XPathResult = typeof other === 'number' ? strToNum(stringValue(n)) : stringValue(n);
			return aSet ? compareAtoms(op, sv, other) : compareAtoms(op, other, sv);
		});
	}
	return compareAtoms(op, a, b);
}

function compareAtoms(op: string, a: XPathResult, b: XPathResult): boolean {
	if (op === '=' || op === '!=') {
		let eq: boolean;
		if (typeof a === 'boolean' || typeof b === 'boolean') eq = toBool(a) === toBool(b);
		else if (typeof a === 'number' || typeof b === 'number') eq = toNum(a) === toNum(b);
		else eq = toStr(a) === toStr(b);
		return op === '=' ? eq : !eq;
	}
	const x = toNum(a);
	const y = toNum(b);
	return op === '<' ? x < y : op === '<=' ? x <= y : op === '>' ? x > y : x >= y;
}

type Fn = (args: Expr[], ctx: Ctx, src: string) => XPathResult;
const ev = (e: Expr, ctx: Ctx, src: string) => evalExpr(e, ctx, src);
const nodeSetArg = (e: Expr | undefined, ctx: Ctx, src: string): XPathNode[] => {
	if (!e) return [ctx.node];
	const v = ev(e, ctx, src);
	if (!Array.isArray(v)) throw new XPathError('Expected a node-set argument', src);
	return v;
};
const strArg = (e: Expr | undefined, ctx: Ctx, src: string): string =>
	e ? toStr(ev(e, ctx, src)) : stringValue(ctx.node);

const fns: Record<string, Fn> = {
	last: (_a, c) => c.size,
	position: (_a, c) => c.pos,
	count: (a, c, s) => nodeSetArg(a[0], c, s).length,
	name: (a, c, s) => {
		const n = nodeSetArg(a[0], c, s)[0];
		return n && (n.type === 'element' || n.type === 'attribute') ? n.name : '';
	},
	'local-name': (a, c, s) => fns.name!(a, c, s),
	string: (a, c, s) => strArg(a[0], c, s),
	concat: (a, c, s) => a.map((e) => toStr(ev(e, c, s))).join(''),
	'starts-with': (a, c, s) => strArg(a[0], c, s).startsWith(strArg(a[1], c, s)),
	'ends-with': (a, c, s) => strArg(a[0], c, s).endsWith(strArg(a[1], c, s)),
	contains: (a, c, s) => strArg(a[0], c, s).includes(strArg(a[1], c, s)),
	'substring-before': (a, c, s) => {
		const x = strArg(a[0], c, s);
		const i = x.indexOf(strArg(a[1], c, s));
		return i < 0 ? '' : x.slice(0, i);
	},
	'substring-after': (a, c, s) => {
		const x = strArg(a[0], c, s);
		const y = strArg(a[1], c, s);
		const i = x.indexOf(y);
		return i < 0 ? '' : x.slice(i + y.length);
	},
	substring: (a, c, s) => {
		const x = [...strArg(a[0], c, s)];
		const start = Math.round(toNum(ev(a[1]!, c, s)));
		const len = a[2] ? Math.round(toNum(ev(a[2], c, s))) : Infinity;
		return x.filter((_, i) => i + 1 >= start && i + 1 < start + len).join('');
	},
	'string-length': (a, c, s) => [...strArg(a[0], c, s)].length,
	'normalize-space': (a, c, s) => strArg(a[0], c, s).trim().replace(/\s+/g, ' '),
	translate: (a, c, s) => {
		const from = [...strArg(a[1], c, s)];
		const to = [...strArg(a[2], c, s)];
		return [...strArg(a[0], c, s)]
			.map((ch) => {
				const i = from.indexOf(ch);
				return i < 0 ? ch : (to[i] ?? '');
			})
			.join('');
	},
	boolean: (a, c, s) => toBool(ev(a[0]!, c, s)),
	not: (a, c, s) => !toBool(ev(a[0]!, c, s)),
	true: () => true,
	false: () => false,
	number: (a, c, s) => (a[0] ? toNum(ev(a[0], c, s)) : strToNum(stringValue(c.node))),
	sum: (a, c, s) => nodeSetArg(a[0], c, s).reduce((t, n) => t + strToNum(stringValue(n)), 0),
	floor: (a, c, s) => Math.floor(toNum(ev(a[0]!, c, s))),
	ceiling: (a, c, s) => Math.ceil(toNum(ev(a[0]!, c, s))),
	round: (a, c, s) => {
		const n = toNum(ev(a[0]!, c, s));
		return Number.isFinite(n) ? Math.floor(n + 0.5) : n;
	}
};

function evalExpr(e: Expr, ctx: Ctx, src: string): XPathResult {
	switch (e.k) {
		case 'num':
			return e.v;
		case 'str':
			return e.v;
		case 'neg':
			return -toNum(evalExpr(e.e, ctx, src));
		case 'fn': {
			const f = fns[e.name];
			if (!f) throw new XPathError(`Unknown function ${e.name}()`, src);
			return f(e.args, ctx, src);
		}
		case 'bin': {
			if (e.op === 'or') return toBool(evalExpr(e.l, ctx, src)) || toBool(evalExpr(e.r, ctx, src));
			if (e.op === 'and') return toBool(evalExpr(e.l, ctx, src)) && toBool(evalExpr(e.r, ctx, src));
			const l = evalExpr(e.l, ctx, src);
			const r = evalExpr(e.r, ctx, src);
			switch (e.op) {
				case '|':
					if (!Array.isArray(l) || !Array.isArray(r))
						throw new XPathError('| needs node-sets', src);
					return docOrder([...l, ...r]);
				case '=':
				case '!=':
				case '<':
				case '<=':
				case '>':
				case '>=':
					return compareValues(e.op, l, r);
				case '+':
					return toNum(l) + toNum(r);
				case '-':
					return toNum(l) - toNum(r);
				case '*':
					return toNum(l) * toNum(r);
				case 'div':
					return toNum(l) / toNum(r);
				case 'mod':
					return toNum(l) % toNum(r);
			}
			throw new XPathError(`Unknown operator ${e.op}`, src);
		}
		case 'path': {
			let start: XPathNode[];
			if (e.base) {
				const b = evalExpr(e.base, ctx, src);
				if (!Array.isArray(b)) {
					if (e.steps.length === 0 && !e.basePreds?.length) return b;
					throw new XPathError('Path step applied to a non-node-set', src);
				}
				start = applyPreds(b, e.basePreds ?? [], false, src);
			} else start = e.absolute ? [rootOfNode(ctx.node)] : [ctx.node];
			return evalSteps(start, e.steps, src);
		}
	}
}

const cache = new Map<string, Expr>();

/** Compile an XPath expression (cached). */
export function compile(xpath: string): Expr {
	let e = cache.get(xpath);
	if (!e) {
		e = new Parser(lex(xpath), xpath).parse();
		if (cache.size > 5000) cache.clear();
		cache.set(xpath, e);
	}
	return e;
}

/** Evaluate an XPath expression with `context` as the context node. */
export function evaluate(xpath: string, context: XPathNode): XPathResult {
	return evalExpr(compile(xpath), { node: context, pos: 1, size: 1 }, xpath);
}

/** Nodes selected by an XPath expression (like C#'s SelectNodes). */
export function selectNodes(xpath: string, context: XPathNode): XPathNode[] {
	const v = evaluate(xpath, context);
	if (!Array.isArray(v)) throw new XPathError('Expression does not select nodes', xpath);
	return v;
}

/** Element nodes selected by an XPath expression. */
export const selectElements = (xpath: string, context: XPathNode): XElement[] =>
	selectNodes(xpath, context).filter((n): n is XElement => n.type === 'element');

/** First node selected, or undefined (like C#'s SelectSingleNode). */
export const selectSingle = (xpath: string, context: XPathNode): XPathNode | undefined =>
	selectNodes(xpath, context)[0];

export const evaluateBoolean = (xpath: string, context: XPathNode) =>
	toBool(evaluate(xpath, context));
export const evaluateString = (xpath: string, context: XPathNode) =>
	toStr(evaluate(xpath, context));
export const evaluateNumber = (xpath: string, context: XPathNode) =>
	toNum(evaluate(xpath, context));

/**
 * Quote a string as an XPath literal, using concat() when it contains both quote kinds.
 * Port of Chummer/Backend/Static/Extensions/StringExtensions.cs: CleanXPath.
 */
export function xpathLiteral(s: string): string {
	if (!s.includes("'")) return `'${s}'`;
	if (!s.includes('"')) return `"${s}"`;
	return `concat('${s.split("'").join(`', "'", '`)}')`;
}
