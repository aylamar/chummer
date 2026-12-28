// SPDX-License-Identifier: GPL-3.0-or-later
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compileRuleset, RulesIndex } from '@chummer/data';
import { parseCharacter } from '@chummer/engine';
import { describe, expect, it } from 'vitest';
import { countTime, DEFAULT_PAY, duesOf, FAME, JOBS, monthlyPay } from './dues.ts';

const runner = (qualities: string[], lifestyles: { name: string; months: number }[] = []) =>
	parseCharacter({
		schemaVersion: 1,
		buildMethod: 'Karma',
		created: true,
		metatype: { name: 'Human', category: 'Metahuman' },
		qualities: qualities.map((name, i) => ({ id: `q${i}`, name })),
		lifestyles: lifestyles.map((l, i) => ({ id: `l${i}`, baseLifestyle: l.name, ...l })),
		expenses: [{ date: '2077-05-01T00:00:00', amount: 50_000, reason: 'Run', type: 'Nuyen' }]
	});

describe('monthly pay', () => {
	it.each([
		[['Day Job (10 hrs)'], 1000],
		[['Day Job (20 hrs)'], 2500],
		[['Day Job (40 hrs)'], 5000],
		[['Day Job (10 hrs)', 'Fame: Local'], 2000],
		[['Day Job (10 hrs)', 'Fame: National'], 4000],
		[['Day Job (10 hrs)', 'Fame: Megacorporate'], 6000],
		[['Day Job (10 hrs)', 'Fame: Global'], 10_000],
		// The best one counts.
		[['Fame: Local', 'Fame: Global', 'Day Job (40 hrs)'], 50_000],
		// Fame alone pays nothing.
		[['Fame: Global'], 0],
		[[], 0]
	])('%j pays %d', (qualities, amount) =>
		expect(monthlyPay(runner(qualities), DEFAULT_PAY).amount).toBe(amount)
	);
});

const dataDir = resolve(import.meta.dirname, '../../../../../.fixtures/data');
describe.skipIf(!existsSync(dataDir))('dues with real data (needs pnpm fixtures)', () => {
	const base: Record<string, string> = {};
	for (const f of readdirSync(dataDir))
		if (f.endsWith('.xml')) base[f] = readFileSync(join(dataDir, f), 'utf8');
	const rules = new RulesIndex(compileRuleset({ base }).bundle);

	it('knows every day job and fame quality by the name in the data', () => {
		for (const name of [...JOBS.map((h) => `Day Job (${h} hrs)`), ...FAME.map((f) => `Fame: ${f}`)])
			expect([name, !!rules.find('quality', '', name)]).toEqual([name, true]);
	});

	it('works out a quarter of pay, rent and a hospital stay', () => {
		const doc = runner(
			['Day Job (20 hrs)', 'Fame: National'],
			[
				{ name: 'Medium', months: 2 },
				{ name: 'Hospitalized, Basic', months: 90 }
			]
		);
		const start = { settled: null, owedPay: [], lifestyles: {} };
		const state = countTime(doc, rules, start, '2077-05-01', '2077-08-01', DEFAULT_PAY);
		expect(duesOf(doc, rules, state, '2077-08-01', DEFAULT_PAY)).toMatchObject({
			pay: { months: ['2077-05', '2077-06', '2077-07'], total: 30_000 },
			lifestyles: [
				// Two months were paid; July and the one that has begun are due.
				{ unit: 'month', paidUntil: '2077-07-01', due: 2, cost: 5000 },
				// 90 days from May 1 end on July 30.
				{ unit: 'day', paidUntil: '2077-07-30', due: 3, cost: 500 }
			],
			balance: 50_000,
			after: 68_500,
			short: 0
		});
	});
});
