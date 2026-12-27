// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { sheetLimits, skillLimit } from './roll-limits.ts';

const skill = (name: string, attribute: string, category: string) =>
	skillLimit({ name, attribute, category });

describe('skillLimit', () => {
	it('follows the linked attribute', () => {
		expect(skill('Sneaking', 'AGI', 'Physical Active').limit).toBe('Physical');
		expect(skill('Perception', 'INT', 'Physical Active').limit).toBe('Mental');
		expect(skill('Con', 'CHA', 'Social Active').limit).toBe('Social');
		expect(skill('Unarmed Combat', 'AGI', 'Combat Active').limit).toBe('Physical');
		expect(skill('Assensing', 'INT', 'Magical Active').limit).toBe('Astral');
		expect(skill('Seattle gangs', 'INT', 'Street').limit).toBe('Mental');
	});

	it('names the source when the limit is not on the character', () => {
		for (const [name, attribute, category, note] of [
			['Pistols', 'AGI', 'Combat Active', /Accuracy/],
			['Gunnery', 'AGI', 'Vehicle Active', /Accuracy/],
			['Pilot Aircraft', 'REA', 'Vehicle Active', /Handling/],
			['Hacking', 'LOG', 'Technical Active', /device/],
			['Spellcasting', 'MAG', 'Magical Active', /Force/],
			['Compiling', 'RES', 'Resonance Active', /Level/]
		] as const) {
			const r = skill(name, attribute, category);
			expect(r.limit, name).toBeUndefined();
			expect(r.note, name).toMatch(note);
		}
	});
});

describe('sheetLimits', () => {
	it('lists the limits a character has', () => {
		const d = { limitPhysical: 5, limitMental: 6, limitSocial: 4, limitAstral: 6 };
		expect(sheetLimits(d, true).map((l) => `${l.name} ${l.value}`)).toEqual([
			'Physical 5',
			'Mental 6',
			'Social 4',
			'Astral 6'
		]);
		expect(sheetLimits({ ...d, limitPhysical: 0 }, false)).toHaveLength(2);
	});
});
