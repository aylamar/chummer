// SPDX-License-Identifier: GPL-3.0-or-later
import { CUSTOM_IMPROVEMENT_TYPES } from '@chummer/engine';
import { describe, expect, it } from 'vitest';
import {
	COMMON_IMPROVEMENTS,
	findImprovements,
	improvementName,
	targetHint
} from './improvement-names.ts';

describe('improvement names', () => {
	it('puts the internal names into words', () => {
		expect(improvementName('WeaponCategoryDV')).toBe('Weapon category damage');
		expect(improvementName('PhysicalCM')).toBe('Physical damage boxes');
		expect(improvementName('DecreaseBODResist')).toBe('Decrease Body resist');
		expect(improvementName('AddESStoStunCMRecovery')).toBe(
			'Add essence to stun damage boxes recovery'
		);
		expect(improvementName('NewAIProgramKarmaCost')).toBe('New A.I. program karma cost');
		expect(improvementName('EssencePenaltyMAGOnlyT100')).toBe(
			'Essence penalty Magic only (hundredths)'
		);
	});

	it('gives every type its own name', () => {
		const names = CUSTOM_IMPROVEMENT_TYPES.map(improvementName);
		expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
	});

	it('finds types by their plain or internal name', () => {
		const find = (q: string) => findImprovements(CUSTOM_IMPROVEMENT_TYPES, q);
		expect(find('')).toHaveLength(COMMON_IMPROVEMENTS.length);
		expect(find('stun boxes')).toContain('StunCM');
		expect(find('physicalcm')).toContain('PhysicalCM');
		expect(find('no such bonus')).toEqual([]);
	});

	it('hints at what a bonus applies to', () => {
		expect(targetHint('Attribute')).toContain('BOD');
		expect(targetHint('SkillGroupLevel')).toBe('Skill group');
		expect(targetHint('Skill')).toContain('Pistols');
		expect(targetHint('SkillCategory')).toBe('Skill category');
		expect(targetHint('WeaponCategoryDV')).toBe('Weapon category');
		expect(targetHint('Nuyen')).toBe('Applies to (if needed)');
	});
});
