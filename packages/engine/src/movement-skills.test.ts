// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { newCharacter } from './character.ts';
import { applyCommands } from './commands.ts';
import { collectImprovements } from './collect.ts';
import { buildSheet } from './sheet.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe.skipIf(!haveCharacters)('skills that need a movement', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `m-${++n}`, now: () => '2080-01-01' };

	it('gives Flight no pool without a fly movement, as Skill.Enabled does', () => {
		// Wesson.chum5 checks the same against Chummer (oracle): Flight 3, pool 0.
		const doc = applyCommands(
			newCharacter({ buildMethod: 'Karma', metatype: { name: 'Human', category: 'Metahuman' } }),
			[{ type: 'setSkill', name: 'Flight', base: 0, karma: 3 }],
			ctx
		);
		const pool = (improvements = collectImprovements(doc, rules).improvements) =>
			buildSheet(doc, { rules, improvements }).skills.find((s) => s.name === 'Flight')!.pool;
		expect(pool()).toBe(0);
		const enabled = [
			...collectImprovements(doc, rules).improvements,
			{
				type: 'SkillEnableMovement',
				improvedName: 'Flight',
				source: 'Custom',
				sourceName: 'test',
				value: 0,
				min: 0,
				max: 0,
				augmented: 0,
				augmentedMax: 0,
				rating: 1,
				enabled: true
			} as const
		];
		expect(pool(enabled)).toBe(4);
	});
});
