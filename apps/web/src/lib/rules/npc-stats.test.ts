// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { compileRuleset, RulesIndex } from '@chummer/data';
import { buildSheet, newCharacter, type Formula } from '@chummer/engine';
import {
	isTyped,
	npcNumbers,
	readNpcStats,
	weaponLine,
	withNpcStats,
	type NpcStats
} from './npc-stats.ts';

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
	it('tell a typed attribute from one of the character', () => {
		const at = (...labels: string[]) =>
			({
				formula: { parts: labels.map((label) => ({ label, value: 3 })), total: 3 }
			}) as Parameters<typeof isTyped>[0];
		expect(isTyped(at('Typed in', 'Wounds and sustaining'))).toBe(true);
		expect(isTyped(at('Points', 'Muscle Toner'))).toBe(false);
		expect(isTyped({ ...at(), formula: undefined })).toBe(false);
	});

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

describe('the numbers typed for an NPC', () => {
	const read = (fields: Record<string, string>, quick = false) =>
		readNpcStats((name) => fields[name] ?? '', quick);

	it('are read from the form, and say what is out of range', () => {
		expect(read({ 'number:initiative': ' 9 ', 'number:armor': '0', 'number:edge': '' })).toEqual({
			stats: typed({ initiative: 9, armor: 0 })
		});
		// The attributes are for quick NPCs only.
		expect(read({ 'attribute:BOD': '3' })).toEqual({ stats: typed({}) });
		for (const bad of ['-1', '101', '1.5', 'x'])
			expect(read({ 'number:edge': bad })).toEqual({
				problem: 'Edge is a whole number from 0 to 100.'
			});
		expect(read({ 'number:edge': '100' })).toEqual({ stats: typed({ edge: 100 }) });
	});

	it('of a quick NPC need an initiative and boxes, typed or from attributes', () => {
		expect(read({}, true)).toMatchObject({
			problem: expect.stringContaining('initiative') as string
		});
		const body = { 'attribute:REA': '4', 'attribute:INT': '3' };
		expect(read(body, true)).toMatchObject({
			problem: expect.stringContaining('physical boxes') as string
		});
		expect(read({ ...body, 'attribute:BOD': '5' }, true)).toEqual({
			stats: { ...typed({}), quick: true, attributes: { REA: 4, INT: 3, BOD: 5 } }
		});
		expect(read({ 'number:initiative': '9', 'number:physical': '10' }, true)).toHaveProperty(
			'stats'
		);
	});

	it('follow from the attributes where nothing is typed', () => {
		const attributes = { BOD: 5, REA: 4, WIL: 2, LOG: 1, INT: 3, CHA: 6 };
		expect(npcNumbers({ attributes, numbers: { armor: 9, memory: 12 } })).toEqual({
			...{ initiative: 7, physical: 11, stun: 9, dodge: 7, damageResistance: 14 },
			...{ composure: 8, judgeIntentions: 9, memory: 12, armor: 9 }
		});
		expect(npcNumbers({ attributes: { REA: 4 }, numbers: {} }).initiative).toBeUndefined();
	});

	it('of weapons need a name, and lose dice to wounds', () => {
		expect(read({ 'weapon:0:damage': '8P' })).toEqual({ problem: 'Give each weapon a name.' });
		expect(read({ 'weapon:0:name': 'Colt', 'weapon:0:dice': '201' })).toMatchObject({
			problem: expect.stringContaining('from 0 to 200') as string
		});
		const both = read({
			...{ 'weapon:0:name': 'Colt', 'weapon:0:dice': '10', 'weapon:0:damage': '8P' },
			...{ 'weapon:2:name': 'Fists' }
		});
		const { weapons } = (both as { stats: NpcStats }).stats;
		expect(weapons.map((w) => [w.name, w.dice])).toEqual([
			['Colt', 10],
			['Fists', null]
		]);
		expect(weapons.map((w) => weaponLine(w, -2))).toEqual(['8 dice, 8P', '']);
		expect(weaponLine(weapons[0], -12)).toBe('0 dice, 8P');
	});
});

it('goes by the boxes typed, and an initiative never falls below 0', () => {
	const doc = newCharacter({ buildMethod: 'Karma', metatype: { name: 'Human' } });
	doc.condition.physical = 9;
	const rules = new RulesIndex(compileRuleset({ base: {} }).bundle);
	const own = buildSheet(doc, { rules, improvements: [] });
	const { derived } = withNpcStats(own, typed({ stun: 14, astral: 1, matrix: 2, initiative: 1 }));
	expect(derived).toMatchObject({
		...{ woundModifier: -3, stunCM: 14, physicalCM: own.derived.physicalCM },
		...{ initiativeValue: 0, astralInitiativeValue: 0, matrixInitiativeHotValue: 0 }
	});
	// A quick NPC has only what was typed for it.
	const quick = withNpcStats(own, { ...typed({ initiative: 9 }), quick: true });
	expect(quick.derived).toMatchObject({ armor: 0, stunCM: 0, memory: 0, initiativeDice: 1 });
});
