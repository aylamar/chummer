// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from 'vitest';
import { compileRuleset, RulesIndex } from '@chummer/data';
import { buildSheet, newCharacter } from '@chummer/engine';
import { withNpcStats, type NpcStats } from './npc-stats.ts';

const typed = (numbers: NpcStats['numbers']): NpcStats => ({
	quick: false,
	attributes: {},
	numbers,
	weapons: []
});

it('replaces the Perception pool of the sheet, less what wounds take off', () => {
	const doc = newCharacter({ buildMethod: 'Karma', metatype: { name: 'Human' } });
	doc.condition.physical = 3;
	const own = buildSheet(doc, {
		rules: new RulesIndex(compileRuleset({ base: {} }).bundle),
		improvements: []
	});
	const skill = (name: string) => ({ name, pool: 5 }) as (typeof own.skills)[number];
	const sheet = { ...own, skills: [skill('Perception'), skill('Sneaking')] };
	const pools = (numbers: NpcStats['numbers']) =>
		withNpcStats(sheet, typed(numbers)).skills.map((s) => s.pool);
	expect(pools({ perception: 9 })).toEqual([8, 5]);
	expect(pools({ perception: 0 })).toEqual([0, 5]);
	expect(pools({ armor: 9 })).toEqual([5, 5]);
});
