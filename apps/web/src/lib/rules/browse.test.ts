// SPDX-License-Identifier: GPL-3.0-or-later
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileRuleset, type DataRecord, type RulesBundle } from '@chummer/data';
import {
	availAt,
	browsableFiles,
	costAt,
	distinct,
	fileLabel,
	filterRecords,
	maxRating,
	recordFields
} from './browse.ts';

const rec = (name: string, category?: string, source?: string): DataRecord => ({
	id: name,
	name,
	category,
	source,
	node: { n: 'x' }
});

describe('browse helpers', () => {
	it('labels files', () => {
		expect(fileLabel('powers.xml')).toBe('Adept powers');
		expect(fileLabel('some_custom.xml')).toBe('Some custom');
	});

	it('filters and lists distinct values', () => {
		const rs = [
			rec('Ambidextrous', 'Positive', 'SR5'),
			rec('Bad Luck', 'Negative', 'SR5'),
			rec('Lucky', 'Positive', 'RF')
		];
		expect(filterRecords(rs, { query: 'LUCK' }).map((r) => r.name)).toEqual(['Bad Luck', 'Lucky']);
		expect(filterRecords(rs, { category: 'Positive', source: 'RF' }).map((r) => r.name)).toEqual([
			'Lucky'
		]);
		expect(distinct(rs, 'source')).toEqual(['RF', 'SR5']);
	});

	it('evaluates cost and availability like Chummer', () => {
		expect(costAt('Rating * 7500', 3)).toBe('22,500');
		expect(costAt('FixedValues(100,200,300)', 2)).toBe('200');
		expect(costAt('Variable(20-100000)', 1)).toBe('Variable(20-100000)');
		expect(availAt('(Rating * 3)F', 4)).toBe('12F');
		expect(availAt('+2R', 1)).toBe('+2R');
	});

	it('builds detail rows', () => {
		const node = {
			n: 'gear',
			c: [
				{ n: 'id', t: 'g' },
				{ n: 'name', t: 'Thing' },
				{ n: 'rating', t: '6' },
				{ n: 'cost', t: 'Rating * 100' },
				{ n: 'avail', t: '4' },
				{
					n: 'bonus',
					c: [
						{ n: 'armor', t: '2' },
						{ n: 'flag', a: { x: '1' } }
					]
				}
			]
		};
		expect(maxRating(node)).toBe(6);
		expect(maxRating({ n: 'q' })).toBe(0);
		expect(recordFields(node, 2)).toEqual([
			{ name: 'rating', value: '6' },
			{ name: 'cost', value: '200', evaluated: true },
			{ name: 'avail', value: '4', evaluated: false },
			{ name: 'bonus', value: '<armor>2</armor>\n<flag x="1" />', nested: true }
		]);
	});

	it('lists the records sections of a bundle', () => {
		const bundle: RulesBundle = {
			format: 1,
			books: [],
			enabledBooks: [],
			files: {
				'qualities.xml': {
					categories: [{ id: '', name: 'Positive', node: { n: 'category' } }],
					qualities: [rec('A'), rec('B')]
				},
				'options.xml': { options: [{ id: '', name: 'x', node: { n: 'x' } }] }
			}
		};
		expect(browsableFiles(bundle)).toEqual([
			{ file: 'qualities.xml', label: 'Qualities', section: 'qualities', count: 2 }
		]);
	});
});

const dataDir = resolve(import.meta.dirname, '../../../../../.fixtures/data');
describe.skipIf(!existsSync(dataDir))('browse real data (needs pnpm fixtures)', () => {
	const base: Record<string, string> = {};
	for (const f of readdirSync(dataDir))
		if (f.endsWith('.xml')) base[f] = readFileSync(join(dataDir, f), 'utf8');
	const { bundle } = compileRuleset({ base });

	it('evaluates every cost and availability in gear without throwing', () => {
		const files = browsableFiles(bundle);
		expect(files.map((f) => f.file)).toEqual(
			expect.arrayContaining(['gear.xml', 'qualities.xml', 'weapons.xml'])
		);
		const gear = bundle.files['gear.xml'].gears;
		const lockpick = gear.find((g) => g.name === 'Autopicker')!;
		const rows = recordFields(lockpick.node, 3);
		expect(rows.find((r) => r.name === 'cost')).toMatchObject({ value: '1,500', evaluated: true });
		for (const g of gear) for (const r of [1, maxRating(g.node) || 1]) recordFields(g.node, r);
	});
});
