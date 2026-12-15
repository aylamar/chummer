// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import type { DataRecord, RulesBundle } from './compile.ts';
import { RulesIndex } from './rules-index.ts';

const rec = (id: string, name: string): DataRecord => ({
	id,
	name,
	category: '',
	source: '',
	page: '',
	node: { n: 'x', c: [{ n: 'name', t: name }] }
});
const bundle = {
	format: 1,
	files: {
		'weapons.xml': {
			weapons: [rec('AAA-1', 'Ares Predator V'), rec('', 'No Id'), rec('dup', 'Ares Predator V')],
			accessories: [rec('bbb-2', 'Smartgun System, Internal')]
		},
		'critters.xml': { metatypes: [rec('ccc-3', 'Spirit of Air')] }
	},
	books: [],
	packs: []
} as unknown as RulesBundle;

describe('RulesIndex', () => {
	const ix = new RulesIndex(bundle);
	it('finds records by id, case-insensitively, then by name', () => {
		expect(ix.find('weapon', 'aaa-1', 'whatever')?.name).toBe('Ares Predator V');
		expect(ix.find('weapon', 'missing', 'No Id')?.name).toBe('No Id');
		expect(ix.find('weapon', '', 'Ares Predator V')?.id).toBe('AAA-1');
		expect(ix.find('accessory', '', 'Smartgun System, Internal')?.id).toBe('bbb-2');
		expect(ix.find('metatype', '', 'Spirit of Air')?.id).toBe('ccc-3');
		expect(ix.find('weapon', '', 'Nothing')).toBeUndefined();
	});
	it('finds a record of a file by id or name', () => {
		expect(ix.record('weapons.xml', 'BBB-2')?.name).toBe('Smartgun System, Internal');
		expect(ix.record('weapons.xml', 'Ares Predator V')?.id).toBe('AAA-1');
		expect(ix.record('weapons.xml', 'nothing')).toBeUndefined();
		expect(ix.record('gear.xml', 'x')).toBeUndefined();
	});
	it('names a record by id in any section of a file', () => {
		expect(ix.nameById('weapons.xml', 'BBB-2')).toBe('Smartgun System, Internal');
		expect(ix.nameById('weapons.xml', 'zzz')).toBeUndefined();
		expect(ix.nameById('gear.xml', 'aaa-1')).toBeUndefined();
	});
});
