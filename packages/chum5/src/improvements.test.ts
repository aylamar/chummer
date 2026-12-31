// SPDX-License-Identifier: GPL-3.0-or-later
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compileRuleset } from '@chummer/data';
import { buildSheet, collectImprovements, type Improvement } from '@chummer/engine';
import { describe, expect, it } from 'vitest';
import { importChum5 } from './import.ts';
import { itemIds, mergeImprovements } from './improvements.ts';
import { RulesIndex } from './link.ts';

const ROOT = resolve(import.meta.dirname, '../../../.fixtures');
const CHARACTERS = join(ROOT, 'characters');
const DATA = join(ROOT, 'data');
const have = existsSync(join(CHARACTERS, 'SCSi.chum5')) && existsSync(DATA);

describe('mergeImprovements', () => {
	it('merges saved improvements with those of items added after an import', () => {
		const doc = { gear: [{ id: 'aaaaaaaa-0000-4000-8000-000000000001' }, { id: 'new-item' }] };
		const imp = (sourceName: string) =>
			({ sourceName, type: 'Text', improvedName: sourceName }) as unknown as Improvement;
		const gone = 'bbbbbbbb-0000-4000-8000-000000000002';
		const merged = mergeImprovements(
			[imp('aaaaaaaa-0000-4000-8000-000000000001'), imp(gone), imp('Metatype')],
			[imp('aaaaaaaa-0000-4000-8000-000000000001'), imp('new-item')],
			doc,
			new Set(['aaaaaaaa-0000-4000-8000-000000000001', gone])
		);
		expect(merged.map((i) => i.sourceName)).toEqual([
			'aaaaaaaa-0000-4000-8000-000000000001',
			'Metatype',
			'new-item'
		]);
		expect(mergeImprovements([], [imp('new-item')], doc, new Set())).toEqual([]);
		// Custom improvements always come from the document, never from the import.
		const custom = (sourceName: string): Improvement => ({
			...imp(sourceName),
			source: 'Custom',
			custom: true
		});
		expect(
			mergeImprovements(
				[custom('c-1')],
				[custom('c-1'), imp('aaaaaaaa-0000-4000-8000-000000000001')],
				doc,
				new Set(['aaaaaaaa-0000-4000-8000-000000000001'])
			)
		).toEqual([custom('c-1')]);
		// Edge burned before the import and since adds up.
		const burned = { ...imp(''), source: 'BurnedEdge' } as Improvement;
		expect(mergeImprovements([burned], [burned], doc, new Set())).toEqual([burned, burned]);
	});

	it.skipIf(!have)(
		"keeps SCSi's hardwire skills unrated, as Chummer does with the save's improvements",
		() => {
			const base: Record<string, string> = {};
			for (const f of readdirSync(DATA))
				if (f.endsWith('.xml')) base[f] = readFileSync(join(DATA, f), 'utf8');
			const rules = new RulesIndex(compileRuleset({ base }).bundle);
			const bytes = new Uint8Array(readFileSync(join(CHARACTERS, 'SCSi.chum5')));
			const { character, savedImprovements } = importChum5(bytes, { rules });
			const collected = collectImprovements(character, rules).improvements;
			const hacking = (improvements: Improvement[]) =>
				buildSheet(character, { rules, improvements }).skills.find((s) => s.name === 'Hacking');
			// Saved by Chummer 5.202 with no Hardwire improvements for its Active Hardwires.
			const merged = mergeImprovements(savedImprovements, collected, character, itemIds(character));
			expect(merged.some((i) => i.type === 'Hardwire')).toBe(false);
			expect(hacking(merged)).toMatchObject({ rating: 0, pool: 7 });
			expect(hacking(collected)).toMatchObject({ rating: 6, pool: 14 });
		}
	);
});
