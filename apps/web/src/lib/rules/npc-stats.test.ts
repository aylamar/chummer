// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { compileRuleset, RulesIndex } from '@chummer/data';
import { buildSheet, newCharacter, type Formula } from '@chummer/engine';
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

describe('formulas of an NPC', () => {
	const doc = newCharacter({ buildMethod: 'Karma', metatype: { name: 'Human' } });
	doc.condition.physical = 6;
	const own = buildSheet(doc, {
		rules: new RulesIndex(compileRuleset({ base: {} }).bundle),
		improvements: []
	});
	const lines = (list: Formula[] | undefined) =>
		(list ?? []).map(
			(f) => `${f.parts.map((p) => `${p.label} ${p.value}`).join(' | ')} = ${f.total}`
		);
	/** Every formula must come to what the sheet shows. */
	const checked = (s: NpcStats) => {
		const sheet = withNpcStats(own, s);
		const { derived: d, formulas: f } = sheet;
		const totals = {
			...{ armor: d.armor, dodge: d.dodge, memory: d.memory, composure: d.composure },
			...{ judgeIntentions: d.judgeIntentions, damageResistance: d.damageResistance },
			...{ physicalCM: d.physicalCM, stunCM: d.stunCM, woundModifier: d.woundModifier }
		};
		for (const [key, total] of Object.entries(totals))
			for (const x of f[key as keyof typeof totals] ?? []) {
				expect(x.total, key).toBe(total);
				expect(
					x.parts.reduce((n, p) => n + p.value, 0),
					key
				).toBe(total);
			}
		for (const key of [
			...(['initiative', 'astralInitiative', 'matrixInitiative'] as const),
			...(['matrixInitiativeCold', 'matrixInitiativeHot'] as const)
		]) {
			if (!f[key]) continue;
			const totals = [d[`${key}Value`], d[`${key}Dice`]];
			expect(
				f[key].map((x) => x.total),
				key
			).toEqual(totals);
			expect(
				f[key].map((x) => x.parts.reduce((n, p) => n + p.value, 0)),
				key
			).toEqual(totals);
		}
		return sheet;
	};

	it('say what was typed, and fit the rest to it', () => {
		const { formulas: f, attributes } = checked(typed({ armor: 9, dodge: 8, edge: 4 }));
		expect(lines(f.armor)).toEqual(['Typed in 9 = 9']);
		expect(lines(f.dodge)).toEqual(['Typed in 8 | Wounds and sustaining -2 = 6']);
		expect(lines(f.damageResistance)).toEqual(['BOD 1 | Armor 9 = 10']);
		expect(attributes.find((a) => a.abbrev === 'EDG')?.formula?.parts).toEqual([
			{ label: 'Typed in', value: 4 }
		]);
		expect(f.composure).toEqual(own.formulas.composure);
	});

	it('count the wounds that other numbers of boxes change', () => {
		const { formulas: f, derived } = checked(typed({ physical: 3 }));
		expect(derived.woundModifier).toBe(-1);
		expect(lines(f.woundModifier)).toEqual(['Boxes filled -1 = -1']);
		expect(lines(f.memory)[0]).toContain('Wounds -1');
	});

	it('tell the initiatives apart', () => {
		const { formulas: f } = checked(typed({ initiative: 12, dice: 3, astral: 9, physical: 3 }));
		expect(lines(f.initiative)).toEqual([
			'Typed in 12 | Wounds and sustaining -1 = 11',
			'Typed in 3 = 3'
		]);
		expect(lines(f.matrixInitiative)).toEqual(lines(f.initiative));
		expect(lines(f.astralInitiative)[0]).toBe('Typed in 9 | Wounds and sustaining -1 = 8');
		expect(lines(f.matrixInitiativeHot)[0]).toContain('Wounds -1');
	});

	it('of a quick NPC are only about what is known', () => {
		const { formulas: f } = checked({
			quick: true,
			attributes: { REA: 4, INT: 3 },
			numbers: { physical: 10, armor: 6, matrix: 8 },
			weapons: []
		});
		expect(lines(f.initiative)[0]).toMatch(/^From its attributes 7/);
		expect(lines(f.armor)).toEqual(['Typed in 6 = 6']);
		expect(lines(f.matrixInitiativeCold)[0]).toMatch(/^Typed in 8/);
		expect(f.astralInitiative).toBeUndefined();
		expect(f.memory).toBeUndefined();
		expect(f.limitPhysical).toBeUndefined();
	});
});
