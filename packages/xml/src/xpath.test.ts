// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { parseXml, rootOf, textOf, type XElement } from './dom.ts';
import {
	evaluate,
	evaluateBoolean,
	evaluateNumber,
	evaluateString,
	selectElements,
	selectNodes,
	selectSingle,
	stringValue,
	XPathError,
	xpathLiteral
} from './xpath.ts';

const doc = parseXml(`<chummer>
	<skills>
		<skill id="a1" category="Combat Active"><name>Pistols</name><rating>3</rating><specs><spec>Revolvers</spec><spec>Tasers</spec></specs></skill>
		<skill id="a2" category="Physical Active"><name>Running</name><rating>1</rating></skill>
		<skill id="a3" category="Combat Active"><name>Blades</name><rating>5</rating><skillgroupdisable>Enchanting</skillgroupdisable></skill>
	</skills>
	<qualities>
		<quality><name>O'Neil "Quote"</name><karma>-5</karma></quality>
	</qualities>
</chummer>`);

const names = (xpath: string, ctx = doc as Parameters<typeof selectNodes>[1]) =>
	selectNodes(xpath, ctx).map(stringValue);

describe('location paths', () => {
	it('selects with absolute and relative paths', () => {
		expect(names('/chummer/skills/skill/name')).toEqual(['Pistols', 'Running', 'Blades']);
		const skills = selectElements('/chummer/skills', doc)[0]!;
		expect(names('skill/name', skills)).toEqual(['Pistols', 'Running', 'Blades']);
		expect(names('./skill[1]/name', skills)).toEqual(['Pistols']);
		expect(selectNodes('/', doc)).toEqual([doc]);
	});

	it('supports predicates on child values, attributes and positions', () => {
		expect(names("/chummer/skills/skill[name = 'Running']/@id")).toEqual(['a2']);
		expect(names("/chummer/skills/skill[@category = 'Combat Active']/name")).toEqual([
			'Pistols',
			'Blades'
		]);
		expect(names('/chummer/skills/skill[2]/name')).toEqual(['Running']);
		expect(names('/chummer/skills/skill[last()]/name')).toEqual(['Blades']);
		expect(names('/chummer/skills/skill[position() > 1][1]/name')).toEqual(['Running']);
		expect(names('/chummer/skills/skill[rating >= 3]/name')).toEqual(['Pistols', 'Blades']);
		expect(names("/chummer/skills/skill[specs/spec = 'Tasers']/name")).toEqual(['Pistols']);
		expect(names("/chummer/skills/skill[not(skillgroupdisable = 'Enchanting')]/name")).toEqual([
			'Pistols',
			'Running'
		]);
	});

	it('supports //, *, .., text(), node() and other axes', () => {
		expect(names('//spec')).toEqual(['Revolvers', 'Tasers']);
		expect(names('/chummer/skills/skill[1]/*').length).toBe(3);
		expect(names('//spec/../../name')).toEqual(['Pistols']);
		expect(names('/chummer/skills/skill[1]/name/text()')).toEqual(['Pistols']);
		expect(selectNodes('/chummer/skills/skill[1]/node()', doc)).toHaveLength(3);
		expect(names('/chummer/skills/skill[2]/following-sibling::skill/name')).toEqual(['Blades']);
		expect(names('/chummer/skills/skill[3]/preceding-sibling::skill[1]/name')).toEqual(['Running']);
		expect(names('//spec[1]/ancestor::skill/name')).toEqual(['Pistols']);
		expect(selectNodes('//spec[1]/ancestor-or-self::*', doc)).toHaveLength(5);
		expect(selectNodes('/chummer/descendant::spec', doc)).toHaveLength(2);
		expect(selectNodes('/chummer/skills/skill[1]/@*', doc)).toHaveLength(2);
		expect(names('/chummer/skills/skill/self::skill/@id')).toEqual(['a1', 'a2', 'a3']);
		expect(names('/chummer/skills/skill[1]/attribute::id')).toEqual(['a1']);
		expect(names("//skill[@id='a1']/descendant-or-self::spec")).toEqual(['Revolvers', 'Tasers']);
		expect(
			selectNodes('//comment()', parseXml('<a><!--x--></a>', { keepComments: true }))
		).toHaveLength(1);
	});

	it('unions return document order without duplicates', () => {
		expect(
			names("//skill[name='Blades']/name | //skill[name='Pistols']/name | //skill[1]/name")
		).toEqual(['Pistols', 'Blades']);
	});

	it('supports filter expressions with predicates and paths', () => {
		expect(names('(//spec)[2]')).toEqual(['Tasers']);
		expect(names('(//skill)[1]/name')).toEqual(['Pistols']);
		expect(evaluate('(1 + 2)', doc)).toBe(3);
	});
});

describe('expressions', () => {
	it('compares node-sets existentially', () => {
		expect(evaluateBoolean("//skill/name = 'Blades'", doc)).toBe(true);
		expect(evaluateBoolean("//skill/name != 'Blades'", doc)).toBe(true);
		expect(evaluateBoolean('//skill/rating > 4', doc)).toBe(true);
		expect(evaluateBoolean('//skill/rating > 5', doc)).toBe(false);
		expect(evaluateBoolean('//skill/rating = //skill[2]/rating', doc)).toBe(true);
		expect(evaluateBoolean('//nothing = false()', doc)).toBe(true);
		expect(evaluateBoolean('3 < //skill/rating', doc)).toBe(true);
		expect(evaluateBoolean("'b' = 'b' and 1 != 2 or false()", doc)).toBe(true);
		expect(evaluateBoolean('1 <= 1 and 2 >= 3', doc)).toBe(false);
		expect(evaluateBoolean('true() = 1', doc)).toBe(true);
		expect(evaluateBoolean("'1' = 1", doc)).toBe(true);
	});

	it('does arithmetic, including * and operator names after names', () => {
		expect(evaluateNumber('//skill[1]/rating * 2 + 1', doc)).toBe(7);
		expect(evaluateNumber('7 div 2', doc)).toBe(3.5);
		expect(evaluateNumber('7 mod 2', doc)).toBe(1);
		expect(evaluateNumber('-(3 - 5)', doc)).toBe(2);
		expect(evaluateNumber('sum(//rating)', doc)).toBe(9);
		expect(evaluateNumber('count(//skill)', doc)).toBe(3);
		expect(evaluateNumber("number('x')", doc)).toBeNaN();
		const skills = selectElements('//skills', doc)[0]!;
		expect(evaluateNumber('count(*)', skills)).toBe(3);
	});

	it('implements the string and number function library', () => {
		const ctx = selectElements('//skill[1]', doc)[0]!;
		expect(evaluateString('name', ctx)).toBe('Pistols');
		expect(evaluateString('name()', ctx)).toBe('skill');
		expect(evaluateString('local-name(@id)', ctx)).toBe('id');
		expect(evaluateString('name(nothing)', ctx)).toBe('');
		expect(evaluateString("concat(name, '-', rating)", ctx)).toBe('Pistols-3');
		expect(evaluateBoolean("starts-with(name, 'Pis')", ctx)).toBe(true);
		expect(evaluateBoolean("ends-with(name, 'ols')", ctx)).toBe(true);
		expect(evaluateBoolean("contains(name, 'sto')", ctx)).toBe(true);
		expect(evaluateString("substring-before('a-b', '-')", ctx)).toBe('a');
		expect(evaluateString("substring-before('ab', '-')", ctx)).toBe('');
		expect(evaluateString("substring-after('a-b', '-')", ctx)).toBe('b');
		expect(evaluateString("substring-after('ab', '-')", ctx)).toBe('');
		expect(evaluateString("substring('12345', 2, 3)", ctx)).toBe('234');
		expect(evaluateString("substring('12345', 2)", ctx)).toBe('2345');
		expect(evaluateNumber('string-length(name)', ctx)).toBe(7);
		expect(evaluateString("normalize-space('  a   b ')", ctx)).toBe('a b');
		expect(evaluateString("translate('abc', 'ab', 'B')", ctx)).toBe('Bc');
		expect(evaluateBoolean('boolean(specs)', ctx)).toBe(true);
		expect(evaluateBoolean('not(nothing)', ctx)).toBe(true);
		expect(evaluateNumber('number(rating)', ctx)).toBe(3);
		expect(evaluateNumber('floor(2.7) + ceiling(2.1) + round(2.5)', ctx)).toBe(8);
		expect(evaluateNumber('round(0 div 0)', ctx)).toBeNaN();
		expect(evaluateString('string(1 = 1)', ctx)).toBe('true');
		expect(evaluateString('string(1 = 2)', ctx)).toBe('false');
		expect(evaluateString('string(0 div 0)', ctx)).toBe('NaN');
		expect(evaluateString('string(-0)', ctx)).toBe('0');
		expect(evaluateString('string()', selectElements('//skill[1]/rating', doc)[0]!)).toBe('3');
		expect(evaluateNumber('number()', selectElements('//skill[1]/rating', doc)[0]!)).toBe(3);
		expect(evaluateNumber('string-length()', selectElements('//skill[1]/rating', doc)[0]!)).toBe(1);
		expect(evaluateBoolean('boolean(0)', ctx)).toBe(false);
		expect(evaluateBoolean("boolean('')", ctx)).toBe(false);
	});

	it('handles names with hyphens and subtraction', () => {
		const d = parseXml('<a><x-y>5</x-y><n>2</n></a>');
		expect(evaluateNumber('/a/x-y - /a/n', d)).toBe(3);
	});

	it('reports errors', () => {
		expect(() => evaluate('foo()', doc)).toThrow(/Unknown function/);
		expect(() => evaluate('/a[', doc)).toThrow(XPathError);
		expect(() => evaluate("'abc", doc)).toThrow(/Unclosed/);
		expect(() => evaluate('1 1', doc)).toThrow(/trailing/);
		expect(() => evaluate('#', doc)).toThrow(/Unexpected character/);
		expect(() => evaluate('bogus::x', doc)).toThrow(/Unsupported axis/);
		expect(() => evaluate('/chummer/[1]', doc)).toThrow(/node test/);
		expect(() => selectNodes('1 + 1', doc)).toThrow(/does not select/);
		expect(() => evaluate('1 | 2', doc)).toThrow(/node-sets/);
		expect(() => evaluate('count(1)', doc)).toThrow(/node-set argument/);
		expect(() => evaluate("('a')/b", doc)).toThrow(/non-node-set/);
		expect(() => evaluate('(', doc)).toThrow(XPathError);
	});
});

describe('helpers', () => {
	it('xpathLiteral quotes strings safely', () => {
		expect(xpathLiteral('plain')).toBe("'plain'");
		expect(xpathLiteral("O'Neil")).toBe(`"O'Neil"`);
		const tricky = `O'Neil "Quote"`;
		const lit = xpathLiteral(tricky);
		expect(lit.startsWith('concat(')).toBe(true);
		const q = selectSingle(`//quality[name = ${lit}]`, doc) as XElement;
		expect(textOf(q)).toContain('-5');
	});

	it('selectSingle returns undefined when nothing matches', () => {
		expect(selectSingle('//nothing', doc)).toBeUndefined();
		expect(stringValue(rootOf(doc))).toContain('Pistols');
	});
});
