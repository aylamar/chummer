// SPDX-License-Identifier: GPL-3.0-or-later
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compileRuleset, RulesIndex } from '@chummer/data';
import { parseCharacter } from '@chummer/engine';
import { describe, expect, it } from 'vitest';
import { daysBetween } from '#lib/campaign-dates.ts';
import {
	countTime,
	DEFAULT_PAY,
	dueDays,
	duesOf,
	FAME,
	JOBS,
	monthlyPay,
	shiftDues,
	upcomingDues
} from './dues.ts';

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

it('comes round again each week or month, and shows once when it is daily', () => {
	const days = (unit: 'day' | 'week' | 'month', from: string, to: string) =>
		dueDays({ next: '2077-05-31', unit }, from, to);
	expect(days('month', '2077-05-01', '2077-07-31')).toEqual([
		'2077-05-31',
		'2077-06-30',
		'2077-07-31'
	]);
	expect(days('month', '2077-06-01', '2077-06-30')).toEqual(['2077-06-30']);
	expect(days('week', '2077-06-01', '2077-06-14')).toEqual(['2077-06-07', '2077-06-14']);
	expect(days('day', '2077-05-01', '2077-06-30')).toEqual(['2077-05-31']);
	expect(days('day', '2077-06-01', '2077-06-30')).toEqual([]);
	expect(days('month', '2077-01-01', '2077-04-30')).toEqual([]);
	// The calendar ends.
	expect(dueDays({ next: '8999-12-31', unit: 'month' }, '8999-12-01', '9000-01-08')).toEqual([]);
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
		// What waits is one thing, what comes next another.
		expect(upcomingDues(doc, rules, state, '2077-08-01', DEFAULT_PAY)).toMatchObject([
			{ id: 'pay', amount: 10_000, next: '2077-09-01', waiting: 3 },
			{ id: 'l0', amount: 5000, next: '2077-09-01', waiting: 2 },
			{ id: 'l1', amount: 500, unit: 'day', next: '2077-08-02', waiting: 3 }
		]);
	});

	it('falls due on the day that passing time makes it due', () => {
		const doc = runner(['Day Job (10 hrs)'], [{ name: 'Low', months: 1 }]);
		const start = { settled: null, owedPay: [], lifestyles: {} };
		const [pay, low] = upcomingDues(doc, rules, start, '2077-01-31', DEFAULT_PAY);
		expect([pay.next, low.next]).toEqual(['2077-02-01', '2077-02-28']);
		const on = (day: string) => {
			const state = countTime(doc, rules, start, '2077-01-31', day, DEFAULT_PAY);
			const { pay, lifestyles } = duesOf(doc, rules, state, day, DEFAULT_PAY);
			return [pay?.months.length ?? 0, lifestyles[0].due];
		};
		expect(on('2077-02-01')).toEqual([1, 0]);
		expect(on('2077-02-27')).toEqual([1, 0]);
		expect(on('2077-02-28')).toEqual([1, 1]);
		// Pay counted before the date was set back does not come again.
		const back = { ...start, settled: '2077-03-05' };
		expect(upcomingDues(doc, rules, back, '2077-01-31', DEFAULT_PAY)[0].next).toBe('2077-04-01');
		// Nothing is due for what is free, or without a job.
		expect(
			upcomingDues(
				runner([], [{ name: 'Street', months: 1 }]),
				rules,
				start,
				'2077-01-31',
				DEFAULT_PAY
			)
		).toEqual([]);
	});

	it('is as far off, and as much of it due, when the date is set without time passing', () => {
		const names = ['Low', 'Hospitalized, Basic', 'Street'];
		const doc = runner(
			['Day Job (10 hrs)'],
			names.map((name) => ({ name, months: 1 }))
		);
		const start = { settled: null, owedPay: [], lifestyles: {} };
		for (const from of ['2077-01-31', '2077-05-10', '2077-05-31', '2077-08-30']) {
			const state = countTime(doc, rules, start, '2077-01-31', from, DEFAULT_PAY);
			for (const to of ['2077-01-29', '2077-02-28', '2077-03-01', '2080-02-29', '2070-12-31']) {
				const moved = { ...state, ...shiftDues(doc, rules, state, from, to) };
				const was = duesOf(doc, rules, state, from, DEFAULT_PAY);
				const is = duesOf(doc, rules, moved, to, DEFAULT_PAY);
				expect(is.lifestyles.map((l) => l.due)).toEqual(was.lifestyles.map((l) => l.due));
				expect(is.pay).toEqual(was.pay);
				was.lifestyles.forEach((l, i) => {
					const off = daysBetween(to, is.lifestyles[i].next) - daysBetween(from, l.next);
					// Months that wait have other lengths there.
					expect(Math.abs(off)).toBeLessThanOrEqual(l.due ? 3 : 0);
				});
				expect(moved.settled).toBe(to);
			}
		}
		// Of a character that cannot be read, only the days move.
		const kept = {
			...start,
			settled: '2077-05-03',
			lifestyles: { x: { until: '2077-05-09', months: 2 } }
		};
		expect(shiftDues(null, rules, kept, '2077-05-01', '2077-04-01')).toEqual({
			settled: '2077-04-03',
			lifestyles: { x: { until: '2077-04-09', months: 2 } }
		});
	});
});
