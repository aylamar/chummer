// SPDX-License-Identifier: GPL-3.0-or-later
//
// Evaluator for the math expressions in Chummer5a data files, such as `Rating * 7500`,
// `number(Body = 0) * 250 + Body * Body * 1000`, `floor({BOD} div 2)` or `[-Rating]`.
//
// Port of Chummer/Backend/Static/CommonFunctions.cs: EvaluateInvariantXPath. Chummer replaces
// tokens like `Rating` or `{STR}` with numbers by string substitution and then hands the result
// to .NET's XPath 1.0 engine on an empty document. We implement the XPath 1.0 expression subset
// that makes sense without a document (no paths), and resolve tokens through a scope instead of
// text replacement.

export type XPathValue = number | boolean | string;

/** Resolves a token to a number. `braced` is true for `{Name}` tokens, false for bare `Name`. */
export type Resolver = (name: string, braced: boolean) => number | undefined;

/** Values for tokens, keyed by name. Bare and braced tokens share the same names. */
export type Scope = Readonly<Record<string, number>> | Resolver;

export class ExpressionError extends Error {
	constructor(
		message: string,
		readonly expression: string
	) {
		super(`${message} in expression "${expression}"`);
		this.name = 'ExpressionError';
	}
}

type Token =
	| { kind: 'num'; value: number }
	| { kind: 'str'; value: string }
	| { kind: 'var'; name: string; braced: boolean }
	| { kind: 'name'; name: string }
	| { kind: 'op'; op: string }
	| { kind: 'eof' };

/**
 * Normalise a math expression the way Chummer does before evaluating it.
 * Port of CommonFunctions.EvaluateInvariantXPath (blnIsMathExpression = true).
 */
export function normalizeMath(expr: string): string {
	let s = expr
		.replaceAll('/', ' div ')
		.replaceAll('\\', ' div ')
		.replaceAll('÷', ' div ')
		.replaceAll(' x ', ' * ')
		.replaceAll('∙', '*')
		.replaceAll('×', '*')
		.replaceAll('[', '(')
		.replaceAll(']', ')');
	while (s.startsWith('+')) s = s.slice(1);
	return s;
}

const isDigit = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9';
const isNameStart = (c: string | undefined) => c !== undefined && /[A-Za-z_]/.test(c);
const isNameChar = (c: string | undefined) => c !== undefined && /[A-Za-z0-9_.-]/.test(c);

function tokenize(src: string, original: string): Token[] {
	const out: Token[] = [];
	let i = 0;
	while (i < src.length) {
		const c = src[i]!;
		if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
			i++;
			continue;
		}
		if (isDigit(c) || (c === '.' && isDigit(src[i + 1]))) {
			let j = i;
			while (isDigit(src[j])) j++;
			if (src[j] === '.') {
				j++;
				while (isDigit(src[j])) j++;
			}
			out.push({ kind: 'num', value: Number(src.slice(i, j)) });
			i = j;
			continue;
		}
		if (c === '{') {
			// Braced token; may contain spaces and nested braces, e.g. {Skill: Pistols}.
			let depth = 1;
			let j = i + 1;
			while (j < src.length && depth > 0) {
				if (src[j] === '{') depth++;
				else if (src[j] === '}') depth--;
				j++;
			}
			if (depth !== 0) throw new ExpressionError('Unclosed {', original);
			out.push({ kind: 'var', name: src.slice(i + 1, j - 1), braced: true });
			i = j;
			continue;
		}
		if (c === "'" || c === '"') {
			const end = src.indexOf(c, i + 1);
			if (end < 0) throw new ExpressionError('Unclosed string literal', original);
			out.push({ kind: 'str', value: src.slice(i + 1, end) });
			i = end + 1;
			continue;
		}
		if (isNameStart(c)) {
			let j = i + 1;
			// XPath names may contain '-' and '.', but in math that collides with subtraction
			// (`Rating-1`). Chummer tokens never contain them, so stop at '-' and '.'.
			while (isNameChar(src[j]) && src[j] !== '-' && src[j] !== '.') j++;
			let name = src.slice(i, j);
			// Hyphenated XPath function names such as starts-with.
			const hyphenated = /^-[a-z]+/.exec(src.slice(j));
			if (hyphenated && Object.hasOwn(functions, name + hyphenated[0])) {
				name += hyphenated[0];
				j += hyphenated[0].length;
			}
			// Chummer: every substituted value has an uppercase letter; XPath keywords and
			// functions are all lowercase (CommonFunctions.HasValuesNeedingReplacementForXPathProcessing).
			if (/[A-Z]/.test(name)) {
				// Multi-word tokens such as `Parent Cost` or `Parent Gear Cost`: two names can never
				// be adjacent in valid XPath, so capitalised words separated by spaces form one token.
				let k = j;
				for (;;) {
					const more = /^ +([A-Z][A-Za-z0-9_]*)/.exec(src.slice(k));
					if (!more) break;
					name += ' ' + more[1];
					k += more[0].length;
				}
				j = k;
				out.push({ kind: 'var', name, braced: false });
			} else out.push({ kind: 'name', name });
			i = j;
			continue;
		}
		const two = src.slice(i, i + 2);
		if (two === '!=' || two === '<=' || two === '>=') {
			out.push({ kind: 'op', op: two });
			i += 2;
			continue;
		}
		if ('+-*()=<>,'.includes(c)) {
			out.push({ kind: 'op', op: c });
			i++;
			continue;
		}
		throw new ExpressionError(`Unexpected character "${c}"`, original);
	}
	out.push({ kind: 'eof' });
	return out;
}

const toNumber = (v: XPathValue): number => {
	if (typeof v === 'number') return v;
	if (typeof v === 'boolean') return v ? 1 : 0;
	const t = v.trim();
	return t === '' || !/^-?(\d+(\.\d*)?|\.\d+)$/.test(t) ? NaN : Number(t);
};
const toBoolean = (v: XPathValue): boolean => {
	if (typeof v === 'boolean') return v;
	if (typeof v === 'number') return v !== 0 && !Number.isNaN(v);
	return v.length > 0;
};
const toStr = (v: XPathValue): string => {
	if (typeof v === 'string') return v;
	if (typeof v === 'boolean') return v ? 'true' : 'false';
	if (Number.isNaN(v)) return 'NaN';
	if (Number.isInteger(v)) return String(v);
	return String(v);
};

/** XPath 1.0 round(): nearest integer, halves round towards positive infinity. */
export const xpathRound = (n: number): number => (Number.isFinite(n) ? Math.floor(n + 0.5) : n);

function compare(op: string, a: XPathValue, b: XPathValue): boolean {
	if (op === '=' || op === '!=') {
		let eq: boolean;
		if (typeof a === 'boolean' || typeof b === 'boolean') eq = toBoolean(a) === toBoolean(b);
		else if (typeof a === 'number' || typeof b === 'number') eq = toNumber(a) === toNumber(b);
		else eq = a === b;
		return op === '=' ? eq : !eq;
	}
	const x = toNumber(a);
	const y = toNumber(b);
	switch (op) {
		case '<':
			return x < y;
		case '<=':
			return x <= y;
		case '>':
			return x > y;
		default:
			return x >= y;
	}
}

type Fn = (args: XPathValue[], expr: string) => XPathValue;
const arity = (name: string, args: XPathValue[], min: number, max: number, expr: string) => {
	if (args.length < min || args.length > max)
		throw new ExpressionError(`Wrong number of arguments to ${name}()`, expr);
};

const functions: Record<string, Fn> = {
	number: (a, e) => (arity('number', a, 1, 1, e), toNumber(a[0]!)),
	floor: (a, e) => (arity('floor', a, 1, 1, e), Math.floor(toNumber(a[0]!))),
	ceiling: (a, e) => (arity('ceiling', a, 1, 1, e), Math.ceil(toNumber(a[0]!))),
	round: (a, e) => (arity('round', a, 1, 1, e), xpathRound(toNumber(a[0]!))),
	not: (a, e) => (arity('not', a, 1, 1, e), !toBoolean(a[0]!)),
	boolean: (a, e) => (arity('boolean', a, 1, 1, e), toBoolean(a[0]!)),
	true: (a, e) => (arity('true', a, 0, 0, e), true),
	false: (a, e) => (arity('false', a, 0, 0, e), false),
	string: (a, e) => (arity('string', a, 1, 1, e), toStr(a[0]!)),
	concat: (a, e) => (arity('concat', a, 2, Infinity, e), a.map(toStr).join('')),
	contains: (a, e) => (arity('contains', a, 2, 2, e), toStr(a[0]!).includes(toStr(a[1]!))),
	'starts-with': (a, e) => (
		arity('starts-with', a, 2, 2, e),
		toStr(a[0]!).startsWith(toStr(a[1]!))
	),
	'string-length': (a, e) => (arity('string-length', a, 1, 1, e), [...toStr(a[0]!)].length),
	// Not XPath 1.0, but cheap to support and handy for our own computed expressions.
	min: (a, e) => (arity('min', a, 1, Infinity, e), Math.min(...a.map(toNumber))),
	max: (a, e) => (arity('max', a, 1, Infinity, e), Math.max(...a.map(toNumber)))
};

class Parser {
	private pos = 0;
	constructor(
		private readonly tokens: Token[],
		private readonly resolve: Resolver,
		private readonly expr: string
	) {}

	private peek(): Token {
		return this.tokens[this.pos]!;
	}
	private next(): Token {
		return this.tokens[this.pos++]!;
	}
	private isOp(op: string): boolean {
		const t = this.peek();
		return t.kind === 'op' && t.op === op;
	}
	private isKeyword(name: string): boolean {
		const t = this.peek();
		return t.kind === 'name' && t.name === name;
	}
	private expect(op: string) {
		if (!this.isOp(op)) throw new ExpressionError(`Expected "${op}"`, this.expr);
		this.pos++;
	}

	parse(): XPathValue {
		const v = this.or();
		if (this.peek().kind !== 'eof')
			throw new ExpressionError('Unexpected trailing input', this.expr);
		return v;
	}

	private or(): XPathValue {
		let left = this.and();
		while (this.isKeyword('or')) {
			this.pos++;
			const right = this.and();
			left = toBoolean(left) || toBoolean(right);
		}
		return left;
	}
	private and(): XPathValue {
		let left = this.equality();
		while (this.isKeyword('and')) {
			this.pos++;
			const right = this.equality();
			left = toBoolean(left) && toBoolean(right);
		}
		return left;
	}
	private equality(): XPathValue {
		let left = this.relational();
		while (this.isOp('=') || this.isOp('!=')) {
			const op = (this.next() as { op: string }).op;
			left = compare(op, left, this.relational());
		}
		return left;
	}
	private relational(): XPathValue {
		let left = this.additive();
		while (this.isOp('<') || this.isOp('<=') || this.isOp('>') || this.isOp('>=')) {
			const op = (this.next() as { op: string }).op;
			left = compare(op, left, this.additive());
		}
		return left;
	}
	private additive(): XPathValue {
		let left = this.multiplicative();
		while (this.isOp('+') || this.isOp('-')) {
			const op = (this.next() as { op: string }).op;
			const right = toNumber(this.multiplicative());
			left = op === '+' ? toNumber(left) + right : toNumber(left) - right;
		}
		return left;
	}
	private multiplicative(): XPathValue {
		let left = this.unary();
		for (;;) {
			if (this.isOp('*')) {
				this.pos++;
				left = toNumber(left) * toNumber(this.unary());
			} else if (this.isKeyword('div')) {
				this.pos++;
				left = toNumber(left) / toNumber(this.unary());
			} else if (this.isKeyword('mod')) {
				this.pos++;
				// XPath mod truncates like JavaScript %.
				left = toNumber(left) % toNumber(this.unary());
			} else return left;
		}
	}
	private unary(): XPathValue {
		if (this.isOp('-')) {
			this.pos++;
			return -toNumber(this.unary());
		}
		// Not XPath, but Chummer strips leading '+' and data has `(+2)`-style operands.
		if (this.isOp('+')) {
			this.pos++;
			return toNumber(this.unary());
		}
		return this.primary();
	}
	private primary(): XPathValue {
		const t = this.next();
		switch (t.kind) {
			case 'num':
			case 'str':
				return t.value;
			case 'var': {
				const v = this.resolve(t.name, t.braced);
				if (v === undefined)
					throw new ExpressionError(
						`Unknown token "${t.braced ? `{${t.name}}` : t.name}"`,
						this.expr
					);
				return v;
			}
			case 'op':
				if (t.op === '(') {
					const v = this.or();
					this.expect(')');
					return v;
				}
				break;
			case 'name': {
				if (this.isOp('(')) {
					this.pos++;
					const fn = functions[t.name];
					if (!fn) throw new ExpressionError(`Unknown function ${t.name}()`, this.expr);
					const args: XPathValue[] = [];
					if (!this.isOp(')')) {
						args.push(this.or());
						while (this.isOp(',')) {
							this.pos++;
							args.push(this.or());
						}
					}
					this.expect(')');
					return fn(args, this.expr);
				}
				throw new ExpressionError(`Unexpected name "${t.name}"`, this.expr);
			}
		}
		throw new ExpressionError('Unexpected end of expression', this.expr);
	}
}

const toResolver = (scope: Scope | undefined): Resolver => {
	if (!scope) return () => undefined;
	if (typeof scope === 'function') return scope;
	return (name) => (Object.hasOwn(scope, name) ? scope[name] : undefined);
};

/** Evaluate an XPath 1.0 expression with tokens resolved from `scope`. Returns the raw XPath value. */
export function evaluateXPath(expr: string, scope?: Scope): XPathValue {
	const tokens = tokenize(expr, expr);
	return new Parser(tokens, toResolver(scope), expr).parse();
}

/**
 * Evaluate a Chummer math expression to a number. Applies Chummer's math normalisation first
 * (`/` to `div`, `[ ]` to `( )`, leading `+` dropped). An empty string or a lone `-` is 0.
 * Throws ExpressionError when the expression is invalid or uses an unknown token.
 */
export function evaluate(expr: string, scope?: Scope): number {
	const s = normalizeMath(expr.trim());
	if (s.trim() === '' || s.trim() === '-') return 0;
	const v = toNumber(evaluateXPath(s, scope));
	if (Number.isNaN(v)) throw new ExpressionError('Result is not a number', expr);
	return v;
}

/** Like evaluate(), but returns undefined instead of throwing. */
export function tryEvaluate(expr: string, scope?: Scope): number | undefined {
	try {
		return evaluate(expr, scope);
	} catch (e) {
		if (e instanceof ExpressionError) return undefined;
		throw e;
	}
}

/** True when the string needs the evaluator, rather than being a plain number. */
export function needsEvaluation(expr: string): boolean {
	return !/^\s*[+-]?(\d+(\.\d*)?|\.\d+)\s*$/.test(expr);
}
