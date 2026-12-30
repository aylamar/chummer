// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { parseCharacter, type CharacterInput } from './character.ts';
import { applyCareerCommand } from './career.ts';
import { collectImprovements } from './collect.ts';
import { comfortOf, comfortPenalties } from './comfort.ts';
import { buildSheet } from './sheet.ts';
import { healingParts } from './test-penalties.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

const runner = (level: string | null, o: Partial<CharacterInput> = {}) =>
	parseCharacter({
		...{ schemaVersion: 1, buildMethod: 'Karma', created: true },
		metatype: { name: 'Human', category: 'Metahuman' },
		qualities: level ? [{ id: 'q', sourceId: '', name: `Creature of Comfort (${level})` }] : [],
		...o
	});
const lifestyle = (name: string) => ({ id: name, sourceId: '', name, baseLifestyle: name });

describe('Creature of Comfort', () => {
	it('costs a die for each lifestyle below the one it needs', () => {
		const lost = (level: string, stayingAt?: string) =>
			comfortPenalties(runner(level, { stayingAt })).map((p) => [p.kind, p.value]);
		expect(lost('High', 'Squatter')).toEqual([
			['Social', -3],
			['Healing', -3]
		]);
		expect(lost('Middle', 'Low')[0]).toEqual(['Social', -1]);
		expect(lost('Luxury', 'Street')[0]).toEqual(['Social', -5]);
		expect(lost('High')).toEqual([]);
		// Left over from before the quality was swapped for a lower one.
		expect(lost('Middle', 'Medium')).toEqual([]);
		expect(comfortPenalties(runner(null, { stayingAt: 'Street' }))).toEqual([]);
	});
	it('starts with the best lifestyle it has below that', () => {
		const likely = (...names: string[]) =>
			comfortOf(runner('High', { lifestyles: names.map(lifestyle) }))!.likely;
		expect(likely()).toBe('Medium');
		expect(likely('Squatter', 'Low')).toBe('Low');
		expect(likely('High')).toBe('Medium');
		expect(comfortOf(runner('Middle'))).toEqual({
			...{ needs: 'Medium', stayingAt: null, likely: 'Low' },
			choices: ['Low', 'Squatter', 'Street']
		});
		expect(comfortOf(runner(null))).toBeNull();
	});
});

describe.skipIf(!haveCharacters)('on a sheet (needs pnpm fixtures)', () => {
	const rules = new RulesIndex(dataBundle());
	const stay = (doc: ReturnType<typeof runner>, to: string | null) =>
		applyCareerCommand(doc, { type: 'stayAt', lifestyle: to }, { rules, newId: () => 'n' });
	const skill = (name: string) => ({
		...{ sourceId: '', name, base: 3, karma: 0, specializations: [] }
	});
	const attributes = Object.fromEntries(
		['BOD', 'AGI', 'CHA', 'WIL'].map((a) => [a, { base: 2, karma: 0 }])
	);
	const doc = runner('High', { attributes, skills: [skill('Etiquette'), skill('Pistols')] });
	const sheet = (d: typeof doc) =>
		buildSheet(d, {
			...{ rules, improvements: collectImprovements(d, rules).improvements },
			testPenalties: comfortPenalties(d)
		});

	it('takes dice off Social skills and healing tests, and says why', () => {
		const [before, after] = [sheet(doc), sheet(stay(doc, 'Low'))];
		const pool = (s: typeof after, name: string) => s.skills.find((k) => k.name === name)!;
		expect(pool(after, 'Etiquette').pool).toBe(pool(before, 'Etiquette').pool - 2);
		expect(pool(after, 'Etiquette').breakdown).toContainEqual({
			...{ label: 'Creature of Comfort in Low', value: -2 }
		});
		expect(pool(after, 'Pistols').pool).toBe(pool(before, 'Pistols').pool);
		// Taken off where the tests are made, together with a medic's bonus.
		expect(after.recovery).toEqual(before.recovery);
		expect(healingParts(after.testPenalties)).toEqual([
			{ label: 'Creature of Comfort in Low', value: -2 }
		]);
		expect(after.comfort?.stayingAt).toBe('Low');
	});
	it('goes away again, and refuses what makes no sense', () => {
		expect(stay(stay(doc, 'Low'), null).stayingAt).toBeUndefined();
		expect(() => stay(doc, 'High')).toThrow('below High');
		expect(() => stay(doc, 'Palace')).toThrow('below High');
		expect(() => stay(runner(null), 'Low')).toThrow('Creature of Comfort');
	});
});
