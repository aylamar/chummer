// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { newCharacter } from './character.ts';
import { collectImprovements } from './collect.ts';
import { applyCommands, type Command } from './commands.ts';
import { buildSheet } from './sheet.ts';
import { penaltyParts, type TestPenalty } from './test-penalties.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

const mental: TestPenalty = { label: 'Cram withdrawal', kind: 'Mental', value: -2 };
const physical: TestPenalty = { label: 'Kamikaze withdrawal', kind: 'Physical', value: -3 };
const social: TestPenalty = { label: 'Severe Cram addiction', kind: 'Social', value: -1 };

it('goes by the attribute, and for Social Tests by the skill', () => {
	const of = (attribute: string, category?: string) =>
		penaltyParts([mental, physical, social], attribute, category).map((p) => p.value);
	expect(of('LOG')).toEqual([-2]);
	expect(of('AGI', 'Combat Active')).toEqual([-3]);
	expect(of('CHA', 'Social Active')).toEqual([-2, -1]);
	expect(of('MAG', 'Magical Active')).toEqual([]);
	expect(penaltyParts(undefined, 'LOG')).toEqual([]);
});

describe.skipIf(!haveCharacters)('on a sheet (needs pnpm fixtures)', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const attrs = ['BOD', 'AGI', 'REA', 'STR', 'CHA', 'INT', 'LOG', 'WIL'];
	const doc = applyCommands(
		newCharacter({ buildMethod: 'Karma', metatype: { name: 'Human', category: 'Metahuman' } }),
		[
			...attrs.map((abbrev): Command => ({ type: 'setAttribute', abbrev, base: 4 }) as Command),
			{ type: 'setSkill', name: 'Pistols', base: 4 },
			{ type: 'setSkill', name: 'Etiquette', base: 4 },
			{ type: 'setSkill', name: 'Hacking', base: 4 },
			{ type: 'addItem', kind: 'weapon', name: 'Ares Predator V' },
			{ type: 'addItem', kind: 'gear', name: 'Microdeck Summit' }
		],
		{ rules, newId: () => `a-${++n}` }
	);
	const { improvements } = collectImprovements(doc, rules);
	const testPenalties = [mental, physical, social];
	const before = buildSheet(doc, { rules, improvements });
	const after = buildSheet(doc, { rules, improvements, testPenalties });
	const sum = (parts: { value: number }[]) => parts.reduce((t, p) => t + p.value, 0);

	it('takes dice off the tests it is for, and says why', () => {
		const lost = (
			pick: (s: typeof after) => { pool: number | null; parts: { value: number }[] }
		) => {
			const [b, a] = [pick(before), pick(after)];
			expect(sum(a.parts)).toBe(a.pool);
			return a.pool! - b.pool!;
		};
		const skill = (name: string) => (s: typeof after) => {
			const k = s.skills.find((x) => x.name === name)!;
			return { pool: k.pool, parts: k.breakdown };
		};
		expect(lost(skill('Pistols'))).toBe(-3);
		expect(lost(skill('Etiquette'))).toBe(-3);
		expect(lost(skill('Hacking'))).toBe(-2);
		expect(after.skills.find((s) => s.name === 'Etiquette')!.breakdown).toEqual([
			...[
				{ label: 'Rating', value: 4 },
				{ label: 'CHA', value: 5 }
			],
			...[mental, social].map(({ label, value }) => ({ label, value }))
		]);
		const gun = (s: typeof after) => {
			const w = s.weapons.find((x) => x.name === 'Ares Predator V')!;
			return { pool: w.pool, parts: w.breakdown };
		};
		expect(lost(gun)).toBe(-3);
		expect(gun(after).parts).toContainEqual({ label: 'Kamikaze withdrawal', value: -3 });
		expect(lost((s) => s.matrix.actions.find((a) => a.name === 'Hack on the Fly')!)).toBe(-2);
		for (const [key, by] of [
			...[['dodge', -3] as const, ['liftAndCarry', -3] as const],
			...[['composure', -2] as const, ['judgeIntentions', -2] as const, ['memory', -2] as const],
			...[['damageResistance', 0] as const]
		])
			expect(
				lost((s) => ({ pool: s.derived[key], parts: s.formulas[key]![0]!.parts })),
				key
			).toBe(by);
		expect(after.derived.initiativeValue).toBe(before.derived.initiativeValue);
		expect(after.testPenalties).toEqual(testPenalties);
	});
	it('never takes a pool below 0', () => {
		const heavy = { ...physical, value: -20 };
		const s = buildSheet(doc, { rules, improvements, testPenalties: [heavy] });
		const pistols = s.skills.find((k) => k.name === 'Pistols')!;
		expect(pistols.pool).toBe(0);
		expect(sum(pistols.breakdown)).toBe(0);
		expect(s.weapons.find((w) => w.name === 'Ares Predator V')!.pool).toBe(0);
	});
});
