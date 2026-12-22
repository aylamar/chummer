// SPDX-License-Identifier: GPL-3.0-or-later
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compileRuleset, toNodeJson } from '@chummer/data';
import { parseXml, rootOf } from '@chummer/xml';
import { describe, expect, it } from 'vitest';
import { importChum5 } from './import.ts';
import { RulesIndex } from './link.ts';
import { checkTotals } from './totals-check.ts';

const ROOT = resolve(import.meta.dirname, '../../../.fixtures');
const CHARACTERS = join(ROOT, 'characters');
const DATA = join(ROOT, 'data');
const have = existsSync(CHARACTERS) && existsSync(DATA);

describe.skipIf(!have)('checkTotals', () => {
	const base: Record<string, string> = {};
	if (have)
		for (const f of readdirSync(DATA))
			if (f.endsWith('.xml')) base[f] = readFileSync(join(DATA, f), 'utf8');
	const rules = have ? new RulesIndex(compileRuleset({ base }).bundle) : undefined!;
	let n = 0;
	const load = (file: string) =>
		importChum5(new Uint8Array(readFileSync(join(CHARACTERS, file))), {
			rules,
			newId: () => `t-${++n}`
		});

	it('puts the check in the import report', () => {
		const { report } = load('Ghile Mear.chum5');
		expect(report.totals).toBeDefined();
		// Attributes, Essence, karma and nuyen left.
		expect(report.totals!.compared).toBeGreaterThanOrEqual(10);
		// Ghile Mear's karma left is known to differ (see build-accuracy.test.ts).
		expect(report.totals!.differences.map((d) => d.label)).toContain('Karma left');
	});

	it('finds a changed attribute total', () => {
		const { character, xml } = load('Ghile Mear.chum5');
		const root = toNodeJson(rootOf(parseXml(xml)));
		const before = checkTotals(root, character, rules);
		const changed = structuredClone(character);
		changed.attributes.BOD = { ...changed.attributes.BOD!, base: changed.attributes.BOD!.base + 1 };
		const after = checkTotals(root, changed, rules);
		expect(after.compared).toBe(before.compared);
		expect(after.differences.find((d) => d.label === 'BOD')).toMatchObject({
			engine: expect.any(Number)
		});
		expect(before.differences.find((d) => d.label === 'BOD')).toBeUndefined();
	});

	it('compares the balances of a career character', () => {
		const files = readdirSync(CHARACTERS).filter((f) => f.endsWith('.chum5'));
		const career = files
			.map((f) => ({ f, r: load(f) }))
			.find(({ r }) => r.character.created && r.report.totals);
		expect(career).toBeDefined();
		const { r } = career!;
		const root = toNodeJson(rootOf(parseXml(r.xml)));
		const check = checkTotals(root, r.character, rules);
		expect(check.compared).toBeGreaterThan(2);
		expect(check.differences.map((d) => d.label)).not.toContain('Karma left');
	});
});
