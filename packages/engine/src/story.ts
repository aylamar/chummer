// SPDX-License-Identifier: GPL-3.0-or-later
// The story builder: a background story written from the character's life modules and the macros
// in lifemodules.xml. Port of Chummer/Backend/Stories/StoryBuilder.cs (GetStory, Write, Macro).
import { childNode, textOf, type RulesIndex, type XmlNodeJson } from '@chummer/data';
import type { Character } from './character.ts';
import { lifeModuleNode, lifeModuleStages } from './lifemodules.ts';

export interface StoryOptions {
	/** A whole number from 0 to n - 1. Callers pass a random source; tests pass fixed ones. */
	random: (n: number) => number;
	/** The current real-world year; the game year is 62 years on, as in Chummer. */
	year: number;
}

/** XPath's string value of a node: its text and all its descendants' text. */
const valueOf = (n: XmlNodeJson | undefined): string =>
	n ? (n.t ?? '') + (n.c ?? []).map(valueOf).join('') : '';

/** Port of StoryBuilder.GetStory: one paragraph per life module, in stage order. */
export function buildStory(doc: Character, rules: RulesIndex, opts: StoryOptions): string {
	const modules = doc.qualities
		.filter((q) => q.type === 'LifeModule')
		.map((q) => lifeModuleNode(rules, q.sourceId || q.name));
	const stages = lifeModuleStages(rules);
	// Port of the selection-style swap in GetStory: put a module of each stage in its place.
	for (let i = 0; i < modules.length; i++) {
		const stageName = stages[Math.min(i, 4)];
		let j: number;
		for (j = i; j < modules.length; j++)
			if (modules[j] && textOf(modules[j], 'stage') === stageName) break;
		if (j !== i && j < modules.length) [modules[i], modules[j]] = [modules[j], modules[i]];
	}
	const macros = rules.bundle.files['lifemodules.xml']?.storybuilder?.find(
		(r) => r.node.n === 'macros'
	)?.node;
	const ctx: Ctx = { doc, macros, persistence: new Map(), opts };
	return modules
		.map((m) => {
			const out = { s: '' };
			write(out, textOf(m, 'story') ?? '', 5, ctx);
			return out.s.trim();
		})
		.join('\n\n');
}

interface Ctx {
	doc: Character;
	macros: XmlNodeJson | undefined;
	persistence: Map<string, string>;
	opts: StoryOptions;
}

/** Add a word, with a space before it unless it is punctuation. */
function emit(out: { s: string }, word: string): void {
	if (!word) return;
	if (out.s && !/\s$/.test(out.s) && !/^[,.;:!?)]/.test(word)) out.s += ' ';
	out.s += word;
}

/**
 * Port of StoryBuilder.Write: words joined by spaces, with macros expanded up to `levels` deep.
 * CHUMMER: Chummer's Write puts no space before a macro's text or after it ("Kimwas born"),
 * lowers `levels` for every macro in a text rather than per level of nesting (so the fifth macro
 * of a story writes nothing), drops what follows $DOLLAR and drops punctuation stuck to a macro
 * ("$real,"). Here words are spaced, depth is per level, "$DOLLAR5" writes "$5" and the
 * punctuation is kept.
 */
function write(out: { s: string }, innerText: string, levels: number, ctx: Ctx): void {
	if (levels <= 0) return;
	const source =
		innerText.startsWith('$') && !innerText.includes(' ') ? macro(innerText, ctx) : innerText;
	for (const word of source.split(/[ \n\r\t]+/)) {
		const trim = word.trim();
		if (!trim) continue;
		if (trim.startsWith('$DOLLAR')) emit(out, '$' + trim.slice(7));
		else if (trim.startsWith('$')) {
			const name = trim.replace(/[,.?!]+$/, '');
			const inner = { s: '' };
			write(inner, name, levels - 1, ctx);
			emit(out, inner.s.trim());
			emit(out, trim.slice(name.length));
		} else emit(out, trim);
	}
}

/** Port of StoryBuilder.Macro. */
function macro(innerText: string, ctx: Ctx): string {
	if (!innerText) return '';
	const endString = innerText
		.toLowerCase()
		.slice(1)
		.replace(/[,.?!]+$/, '');
	const cut = endString.indexOf('_');
	const [macroName, macroPool] =
		cut >= 0 ? [endString.slice(0, cut), endString.slice(cut + 1)] : [endString, endString];
	const { doc } = ctx;
	switch (macroName.toUpperCase()) {
		case 'METATYPE':
			return doc.metatype.name.toLowerCase();
		case 'METAVARIANT':
			return (doc.metatype.metavariant?.name ?? '').toLowerCase();
		case 'STREET':
			return doc.identity.alias || 'Alias ';
		case 'REAL':
			return doc.identity.name || 'Unnamed John Doe ';
		case 'YEAR': {
			const age = doc.identity.age.trim();
			if (/^[+-]?\d+$/.test(age)) {
				const year = Number(age);
				const offset = /^[+-]?\d+$/.test(macroPool) ? Number(macroPool) : 0;
				return String(ctx.opts.year + 62 + offset - year);
			}
			return `(ERROR PARSING "${doc.identity.age}")`;
		}
	}
	const user = childNode(ctx.macros, macroName);
	if (user) {
		let first = user.c?.[0];
		// CHUMMER: a macro whose entries are not wrapped in <random> or <persistent> (famousdesc in
		// Chummer's own data) gives a formatting error there; here it is read as a random list.
		if (first && !/^(random|persistent)$/i.test(first.n) && user.c!.every((c) => !c.c?.length))
			first = { n: 'random', c: user.c };
		if (first) {
			let selected = ctx.persistence.get(macroPool);
			if (selected === undefined) {
				const kind = first.n.toUpperCase();
				if (kind !== 'RANDOM' && kind !== 'PERSISTENT')
					return `(Formating error in $DOLLAR${macroName})`;
				const options = (first.c ?? []).filter((c) => c.n !== 'default');
				if (options.length) {
					const pick = options.length > 1 ? ctx.opts.random(options.length) : 0;
					selected = options[pick]?.n;
					if (kind === 'PERSISTENT' && selected) ctx.persistence.set(macroPool, selected);
				}
			}
			if (selected) {
				const value = valueOf(childNode(first, selected));
				if (value) return value;
			}
			const fallback = valueOf(childNode(first, 'default'));
			if (fallback) return fallback;
			return `(Unknown key ${macroPool} in $DOLLAR${macroName})`;
		}
		return valueOf(user);
	}
	return `(Unknown Macro $DOLLAR${innerText.slice(1)})`;
}
