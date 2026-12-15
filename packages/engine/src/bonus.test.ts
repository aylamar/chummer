// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import type { XmlNodeJson } from '@chummer/data';
import {
	createImprovements,
	handlerNames,
	hasHandler,
	innerText,
	valueToDec,
	valueToInt
} from './bonus.ts';
import './handlers/index.ts';
import { COST_HANDLERS, NAMED_HANDLERS, TYPED_HANDLERS } from './handlers/families.ts';
import { FLAG_HANDLERS, VALUE_HANDLERS } from './handlers/simple.ts';

/** Tiny XML-ish builder for bonus nodes. */
const el = (
	n: string,
	inner?: string | XmlNodeJson[],
	a?: Record<string, string>
): XmlNodeJson => ({
	n,
	...(a ? { a } : {}),
	...(typeof inner === 'string' ? { t: inner } : inner ? { c: inner } : {})
});
const run = (
	bonus: XmlNodeJson[],
	extra: Partial<Parameters<typeof createImprovements>[1]> = {},
	a?: Record<string, string>
) =>
	createImprovements(el('bonus', bonus, a), {
		source: 'Quality',
		sourceName: 'q1',
		rating: 1,
		...extra
	});

describe('values', () => {
	it('replaces Rating and evaluates like ValueToInt', () => {
		expect(valueToDec('Rating * 2', 3)).toBe(6);
		expect(valueToDec('{Rating} + 1', 2)).toBe(3);
		expect(valueToDec('FixedValues(1,2,3)', 2)).toBe(2);
		expect(valueToInt('Rating * 0.5', 3)).toBe(2);
		expect(valueToInt('-1.5', 1)).toBe(-2);
		expect(valueToDec('{BOD} + 1', 1, (n) => (n === 'BOD' ? 4 : undefined))).toBe(5);
		expect(valueToDec('', 1)).toBe(0);
		expect(valueToDec('not a number(', 1)).toBe(0);
		expect(valueToDec('abc', 1)).toBe(0);
	});

	it('reads inner text like XmlNode.InnerText', () => {
		expect(innerText(el('x', [el('a', '1'), el('b', '2')]))).toBe('12');
		expect(innerText(undefined)).toBe('');
	});
});

describe('createImprovements', () => {
	it('returns nothing for an empty bonus', () => {
		expect(
			createImprovements(undefined, { source: 'Quality', sourceName: 'x', rating: 1 })
		).toEqual({
			improvements: [],
			selectedValue: '',
			warnings: []
		});
	});

	it('applies selecttext from the forced value and the unique attribute', () => {
		const r = run(
			[el('selecttext'), el('armor', '2')],
			{ forcedValue: 'Ares' },
			{ unique: 'armorx' }
		);
		expect(r.selectedValue).toBe('Ares');
		expect(r.improvements.map((i) => [i.type, i.improvedName, i.uniqueName])).toEqual([
			['Text', 'Ares', 'armorx'],
			['Armor', '', 'armorx']
		]);
	});

	it('warns about unknown bonuses but not about empty ones', () => {
		const r = run([el('nosuchbonus', '1'), el('emptything')], { friendlyName: 'Thing' });
		expect(r.warnings).toEqual(['Unknown bonus <nosuchbonus> on Thing']);
	});

	it('registers every generated handler', () => {
		for (const name of [
			...Object.keys(VALUE_HANDLERS),
			...Object.keys(FLAG_HANDLERS),
			...Object.keys(COST_HANDLERS),
			...Object.keys(TYPED_HANDLERS),
			...Object.keys(NAMED_HANDLERS)
		])
			expect(hasHandler(name)).toBe(true);
		expect(handlerNames().length).toBeGreaterThan(200);
	});

	it('runs generated handlers', () => {
		const r = run(
			[
				el('memory', 'Rating'),
				el('ambidextrous'),
				el('attributekarmacost', [
					el('name', 'BOD'),
					el('val', '-1'),
					el('min', '2'),
					el('condition', 'create')
				]),
				el('newspellkarmacost', '-1', { type: 'Combat' }),
				el('sociallimit', '2')
			],
			{ rating: 3 }
		);
		expect(
			r.improvements.map((i) => [i.type, i.improvedName, i.value, i.min, i.condition ?? ''])
		).toEqual([
			['Memory', '', 3, 0, ''],
			['Ambidextrous', '', 0, 0, ''],
			['AttributeKarmaCost', 'BOD', -1, 2, 'create'],
			['NewSpellKarmaCost', 'Combat', -1, 0, ''],
			['SocialLimit', 'Social', 2, 0, '']
		]);
	});
});
