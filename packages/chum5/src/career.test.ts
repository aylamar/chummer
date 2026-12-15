// SPDX-License-Identifier: GPL-3.0-or-later
// Career balances: the karma and nuyen Chummer saved equal the sum of each character's expense log.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compileRuleset } from '@chummer/data';
import { balances } from '@chummer/engine';
import { describe, expect, it } from 'vitest';
import { importChum5 } from './import.ts';
import { RulesIndex } from './link.ts';

const ROOT = resolve(import.meta.dirname, '../../../.fixtures');
const CHARACTERS = join(ROOT, 'characters');
const DATA = join(ROOT, 'data');
const have = existsSync(CHARACTERS) && existsSync(DATA);

describe.skipIf(!have)('career balances of the sample characters', () => {
	it('match the saved karma and nuyen', () => {
		const base: Record<string, string> = {};
		for (const f of readdirSync(DATA))
			if (f.endsWith('.xml')) base[f] = readFileSync(join(DATA, f), 'utf8');
		const rules = new RulesIndex(compileRuleset({ base }).bundle);
		let careers = 0;
		for (const file of readdirSync(CHARACTERS).filter((f) => f.endsWith('.chum5'))) {
			const text = readFileSync(join(CHARACTERS, file), 'utf8');
			if (!text.includes('<created>True</created>')) continue;
			careers++;
			const { character } = importChum5(text, { rules, fileName: file });
			const saved = (tag: string) => savedValue(text, tag);
			expect(balances(character), file).toMatchObject({
				karma: saved('karma'),
				nuyen: saved('nuyen')
			});
		}
		expect(careers).toBeGreaterThanOrEqual(5);
	});
});

/** The top-level <karma> or <nuyen> of a saved character: the one indented two spaces. */
function savedValue(text: string, tag: string): number {
	const m = new RegExp(`^  <${tag}>([^<]*)</${tag}>`, 'm').exec(text);
	return Number(m?.[1] ?? 0);
}
