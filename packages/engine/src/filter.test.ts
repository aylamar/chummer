// SPDX-License-Identifier: GPL-3.0-or-later
import { toNodeJson } from '@chummer/data';
import { parseXml, rootOf } from '@chummer/xml';
import { describe, expect, it } from 'vitest';
import { processFilterOperation } from './filter.ts';

const xml = (s: string) => toNodeJson(rootOf(parseXml(s)));
const weapon = xml(
	'<weapon><name>Ares Predator V</name><category>Heavy Pistols</category><conceal>0</conceal>' +
		'<ammo>15(c)</ammo><accessorymounts><mount>Top</mount><mount>Barrel</mount></accessorymounts>' +
		'<empty /></weapon>'
);
const pass = (ops: string, isOr = false) =>
	processFilterOperation(weapon, xml(`<w>${ops}</w>`), isOr);

describe('filter operations', () => {
	it('compares leaves with the operation', () => {
		expect(pass('<name>Ares Predator V</name>')).toBe(true);
		expect(pass('<name>Other</name>')).toBe(false);
		expect(pass('<name operation="contains">predator</name>')).toBe(true);
		expect(pass('<name operation="doesnotequal">Other</name>')).toBe(true);
		expect(pass('<conceal operation="greaterthan">0</conceal>')).toBe(false);
		expect(pass('<conceal operation="greaterthanequals">0</conceal>')).toBe(true);
		expect(pass('<conceal operation="lessthan">1</conceal>')).toBe(true);
		expect(pass('<conceal operation="lessthanequals">-1</conceal>')).toBe(false);
		expect(pass('<conceal operation="greaterthan">x</conceal>')).toBe(false);
		expect(pass('<ammo operation="contains">(c)</ammo>')).toBe(true);
		expect(pass('<missing operation="exists" />')).toBe(false);
		expect(pass('<ammo operation="exists" />')).toBe(true);
		expect(pass('<ammo NOT="" operation="exists" />')).toBe(false);
		expect(pass('<empty />')).toBe(true);
		expect(pass('<empty operation="greaterthan" />')).toBe(false);
		expect(pass('<name />')).toBe(false);
	});

	it('nests AND, OR, NOR and NAND, and checks children of a node', () => {
		expect(pass('<OR><name>Other</name><category>Heavy Pistols</category></OR>')).toBe(true);
		expect(pass('<NOR><name>Other</name><category>Heavy Pistols</category></NOR>')).toBe(false);
		expect(pass('<AND><name>Ares Predator V</name><category>Shotguns</category></AND>')).toBe(
			false
		);
		expect(pass('<NAND><name>Ares Predator V</name><category>Shotguns</category></NAND>')).toBe(
			true
		);
		expect(pass('<name>Other</name><category>Heavy Pistols</category>', true)).toBe(true);
		expect(pass('<accessorymounts><mount>Barrel</mount></accessorymounts>')).toBe(true);
		expect(pass('<accessorymounts><mount>Under</mount></accessorymounts>')).toBe(false);
		expect(
			pass('<accessorymounts OR=""><mount>Under</mount><mount>Top</mount></accessorymounts>')
		).toBe(true);
		expect(pass('<accessorymounts><mount checktype="all">Top</mount></accessorymounts>')).toBe(
			false
		);
		// No matching nodes: "all" holds, "any" does not.
		expect(pass('<mount checktype="all">Top</mount>')).toBe(true);
		expect(pass('<mount>Top</mount>')).toBe(false);
		expect(pass('<NONE />')).toBe(false);
		expect(processFilterOperation(undefined, xml('<w><NONE /></w>'), false)).toBe(true);
		expect(processFilterOperation(undefined, xml('<w><name>x</name></w>'), false)).toBe(false);
		expect(processFilterOperation(weapon, undefined, false)).toBe(false);
	});
});
