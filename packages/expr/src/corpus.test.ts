// SPDX-License-Identifier: GPL-3.0-or-later
//
// WP2.2: every distinct expression in Chummer's data files must parse, and their values at
// ratings 1 to 6 are snapshotted. Reads .fixtures/data (run `pnpm fixtures` first).

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { evaluate } from './evaluate.ts';
import { parseAvailability } from './availability.ts';
import { processFixedValues } from './fixed-values.ts';

const dataDir = resolve(
	process.env.CHUMMER_FIXTURES ?? join(import.meta.dirname, '../../../.fixtures'),
	'data'
);
const haveFixtures = existsSync(dataDir);

/** Leaf elements whose text Chummer runs through the expression evaluator. */
const numericTags = [
	'cost',
	'ess',
	'capacity',
	'armorcapacity',
	'weight',
	'addtoparentess',
	'addtoparentcapacity'
];
const availTags = ['avail'];
/** Critter attribute columns use F (Force) instead of Rating. */
const forceTags = /^(bod|agi|rea|str|cha|int|log|wil|ini|edg|mag|res|ess|dep)(min|max|aug)?$/;

const decodeEntities = (s: string) =>
	s
		.replaceAll('&lt;', '<')
		.replaceAll('&gt;', '>')
		.replaceAll('&quot;', '"')
		.replaceAll('&apos;', "'")
		.replaceAll('&amp;', '&');

interface Corpus {
	numeric: Map<string, string>;
	avail: Map<string, string>;
	force: Map<string, string>;
}

function collect(): Corpus {
	const corpus: Corpus = { numeric: new Map(), avail: new Map(), force: new Map() };
	const leaf = /<([a-z]+)>([^<]+)<\/\1>/g;
	for (const file of readdirSync(dataDir)
		.filter((f) => f.endsWith('.xml'))
		.sort()) {
		const xml = readFileSync(join(dataDir, file), 'utf8');
		for (const m of xml.matchAll(leaf)) {
			const tag = m[1]!;
			const text = decodeEntities(m[2]!.trim());
			if (!text) continue;
			const where = `${file}:${tag}`;
			if (numericTags.includes(tag)) corpus.numeric.set(text, where);
			else if (availTags.includes(tag)) corpus.avail.set(text, where);
			else if (file === 'critters.xml' && forceTags.test(tag)) corpus.force.set(text, where);
		}
	}
	return corpus;
}

/** Placeholder values for tokens other than Rating, so expressions can be checked for syntax. */
const anyToken = (name: string) => (name === 'Rating' ? undefined : 3);

/**
 * Chummer item classes pre-process some strings before the evaluator sees them: capacity
 * strings may be `[n]` or `a/[b]` (two capacities), and "Variable(a-b)" or "*" mean user-chosen.
 */
function isSpecialCase(text: string): boolean {
	return (
		text.startsWith('Variable(') ||
		text === '*' ||
		text === '[*]' ||
		text.includes('/[') ||
		// Cyberware suites: "12F or Gear" takes the availability of the gear it holds.
		text.endsWith(' or Gear') ||
		// Critter essence rolls such as 2D6.
		/^\d+D6$/.test(text) ||
		/^\d+-\d+$/.test(text)
	);
}

describe.skipIf(!haveFixtures)('expression corpus from Chummer data', () => {
	const corpus = haveFixtures
		? collect()
		: { numeric: new Map(), avail: new Map(), force: new Map() };

	it('found a meaningful number of expressions', () => {
		expect(corpus.numeric.size).toBeGreaterThan(200);
		expect(corpus.avail.size).toBeGreaterThan(100);
		expect(corpus.force.size).toBeGreaterThan(20);
	});

	it('parses every cost, essence, capacity and weight expression', () => {
		const failures: string[] = [];
		const values: Record<string, (number | string)[]> = {};
		for (const [text, where] of [...corpus.numeric].sort(([a], [b]) => a.localeCompare(b))) {
			if (isSpecialCase(text)) continue;
			const row: (number | string)[] = [];
			for (let rating = 1; rating <= 6; rating++) {
				const expr = processFixedValues(text, rating);
				try {
					row.push(
						Number(evaluate(expr, (n) => (n === 'Rating' ? rating : anyToken(n))).toFixed(6))
					);
				} catch (e) {
					failures.push(`${where} ${JSON.stringify(text)}: ${(e as Error).message}`);
					break;
				}
			}
			values[text] = row;
		}
		expect(failures).toEqual([]);
		expect(values).toMatchSnapshot();
	});

	it('parses every availability expression', () => {
		const failures: string[] = [];
		const values: Record<string, string[]> = {};
		for (const [text, where] of [...corpus.avail].sort(([a], [b]) => a.localeCompare(b))) {
			if (isSpecialCase(text)) continue;
			const row: string[] = [];
			for (let rating = 1; rating <= 6; rating++) {
				const ok = parseAvailability(text, rating, (n) => (n === 'Rating' ? undefined : 3));
				row.push(`${ok.addToParent ? '+' : ''}${ok.value}${ok.suffix}`);
			}
			values[text] = row;
			try {
				const stripped = processFixedValues(text, 1).replace(/[RF]$/, '').replace(/^[+-]/, '');
				if (stripped.trim() !== '') evaluate(stripped, (n) => (n === 'Rating' ? 1 : anyToken(n)));
			} catch (e) {
				failures.push(`${where} ${JSON.stringify(text)}: ${(e as Error).message}`);
			}
		}
		expect(failures).toEqual([]);
		expect(values).toMatchSnapshot();
	});

	it('parses every critter attribute expression with F as Force', () => {
		const failures: string[] = [];
		const values: Record<string, number[]> = {};
		for (const [text, where] of [...corpus.force].sort(([a], [b]) => a.localeCompare(b))) {
			if (isSpecialCase(text)) continue;
			const row: number[] = [];
			for (let force = 1; force <= 6; force++) {
				try {
					row.push(evaluate(text, (n) => (n === 'F' ? force : anyToken(n))));
				} catch (e) {
					failures.push(`${where} ${JSON.stringify(text)}: ${(e as Error).message}`);
					break;
				}
			}
			values[text] = row;
		}
		expect(failures).toEqual([]);
		expect(values).toMatchSnapshot();
	});
});
