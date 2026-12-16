// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { buildSettings, checkBuild } from './build.ts';
import { newCharacter } from './character.ts';
import { collectImprovements } from './collect.ts';
import { applyCommands, CommandError, type Command } from './commands.ts';
import { applyCareerCommand } from './career.ts';
import {
	applyHouseRules,
	gameplayOptions,
	HOUSE_RULES,
	houseRule,
	houseRuleValue
} from './house-rules.ts';
import { buildSheet } from './sheet.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe('house rules', () => {
	it('knows its rules and lays overrides over settings', () => {
		expect(new Set(HOUSE_RULES.map((r) => r.key)).size).toBe(HOUSE_RULES.length);
		expect(houseRule('karma.foci.Spell Focus')).toMatchObject({ group: 'Focus bonding' });
		expect(houseRule('karma.foci.')).toBeUndefined();
		const base = {
			buildKarma: 25,
			restrictRecoil: true,
			karma: { attribute: 5, foci: { 'Spell Focus': 2 } }
		} as never;
		const out = applyHouseRules(base, {
			buildKarma: 30,
			restrictRecoil: false,
			'karma.attribute': 4,
			'karma.foci.Spell Focus': 1,
			'karma.foci.Nothing Focus': 9,
			unknown: 3,
			availability: 'twelve'
		});
		expect(out).toMatchObject({
			buildKarma: 30,
			restrictRecoil: false,
			karma: { attribute: 4, foci: { 'Spell Focus': 1 } }
		});
		expect(out).not.toHaveProperty('unknown');
		expect(out).not.toHaveProperty('availability');
		expect((out as { karma: { foci: object } }).karma.foci).not.toHaveProperty('Nothing Focus');
		expect(applyHouseRules(base, {})).toBe(base);
		expect(houseRuleValue(out, 'karma.attribute')).toBe(4);
		expect(houseRuleValue(out, 'karma.foci.Spell Focus')).toBe(1);
		expect(houseRuleValue(out, 'buildKarma')).toBe(30);
		expect(houseRuleValue(out, 'karma')).toBeUndefined();
	});
});

describe.skipIf(!haveCharacters)('house rules on a character', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `h-${++n}` };
	const human = { name: 'Human', category: 'Metahuman' };

	it('changes karma costs and build karma, and rejects bad rules', () => {
		const start = newCharacter({ buildMethod: 'Karma', metatype: human });
		const cmds: Command[] = [
			{ type: 'setHouseRule', key: 'buildKarma', value: 900 },
			{ type: 'setHouseRule', key: 'karma.attribute', value: 3 },
			{ type: 'setAttribute', abbrev: 'BOD', karma: 1 }
		];
		const doc = applyCommands(start, cmds, ctx);
		expect(doc.houseRules).toEqual({ buildKarma: 900, 'karma.attribute': 3 });
		const settings = buildSettings(doc, rules);
		expect(settings).toMatchObject({ buildKarma: 900, karma: { attribute: 3 } });
		const { improvements } = collectImprovements(doc, rules);
		const check = checkBuild(doc, {
			rules,
			improvements,
			sheet: buildSheet(doc, { rules, improvements })
		});
		expect(check.karmaSpent.find((l) => l.label === 'Attributes')?.karma).toBe(6);

		const reset = applyCommands(
			doc,
			[{ type: 'setHouseRule', key: 'buildKarma', value: null }],
			ctx
		);
		expect(reset.houseRules).toEqual({ 'karma.attribute': 3 });
		expect(applyCommands(reset, [{ type: 'clearHouseRules' }], ctx).houseRules).toEqual({});
		expect(() =>
			applyCommands(doc, [{ type: 'setHouseRule', key: 'nope', value: 1 }], ctx)
		).toThrow(CommandError);
		expect(() =>
			applyCommands(doc, [{ type: 'setHouseRule', key: 'restrictRecoil', value: 1 }], ctx)
		).toThrow('Restrict recoil needs a yes or no.');
		expect(() =>
			applyCommands(doc, [{ type: 'setHouseRule', key: 'buildKarma', value: 'x' }], ctx)
		).toThrow('needs a number');
	});

	it('picks a gameplay option for the build method during creation only', () => {
		const options = gameplayOptions(rules);
		const karmaOptions = options.filter((o) => o.buildMethod === 'Karma');
		const first = karmaOptions[0]!;
		expect(karmaOptions.length).toBeGreaterThan(0);
		const other = options.find((o) => o.buildMethod && o.buildMethod !== 'Karma')!;
		const doc = newCharacter({ buildMethod: 'Karma', metatype: human });
		const picked = applyCommands(doc, [{ type: 'setGameplayOption', settings: first.name }], ctx);
		expect(picked.settings).toBe(first.id);
		expect(() =>
			applyCommands(doc, [{ type: 'setGameplayOption', settings: other.id }], ctx)
		).toThrow('different build method');
		expect(() =>
			applyCommands(doc, [{ type: 'setGameplayOption', settings: 'Nope' }], ctx)
		).toThrow('no gameplay option');
		const career = { ...picked, created: true };
		expect(() =>
			applyCommands(career, [{ type: 'setGameplayOption', settings: first.id }], ctx)
		).toThrow('only change during creation');
		const ruled = applyCareerCommand(
			career,
			{ type: 'setHouseRule', key: 'karma.spell', value: 4 },
			ctx
		);
		expect(ruled.houseRules).toEqual({ 'karma.spell': 4 });
	});
});
