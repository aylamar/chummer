// SPDX-License-Identifier: GPL-3.0-or-later
// Which initiative the tracker offers: Chummer's sample characters, and NPCs with typed-in stats.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { importChum5 } from '@chummer/chum5';
import { compileRuleset, RulesIndex } from '@chummer/data';
import { buildSheet, collectImprovements, newCharacter } from '@chummer/engine';
import { describe, expect, it } from 'vitest';
import { withNpcStats, type NpcStats } from '#lib/rules/npc-stats.ts';
import { fightNumbers } from './campaign-combat.ts';

const FIXTURES = resolve(import.meta.dirname, '../../../../../.fixtures');

// Run `pnpm fixtures` for these.
describe.skipIf(!existsSync(join(FIXTURES, 'characters')))('sample characters', () => {
	const load = () => {
		const dir = join(FIXTURES, 'data');
		const files = readdirSync(dir).filter((f) => f.endsWith('.xml'));
		const base = Object.fromEntries(files.map((f) => [f, readFileSync(join(dir, f), 'utf8')]));
		return new RulesIndex(compileRuleset({ base }).bundle);
	};

	it('can use what fits them, with the numbers on their sheets', () => {
		const rules = load();
		const modes = (file: string) => {
			const doc = importChum5(readFileSync(join(FIXTURES, 'characters', file))).character;
			const { improvements } = collectImprovements(doc, rules);
			const all = fightNumbers(buildSheet(doc, { rules, improvements }), null).modes;
			return Object.entries(all).map(([mode, i]) => `${mode} ${i.value} + ${i.dice}d6`);
		};
		// A magician with a commlink.
		expect(modes('Munin_Career.chum5')).toEqual([
			'physical 4 + 1d6',
			'astral 4 + 3d6',
			'ar 4 + 1d6',
			'cold 8 + 3d6',
			'hot 8 + 4d6'
		]);
		// A technomancer with a living persona. Chummer saved 11, with a custom limb count of 5: with
		// the usual 6, Strength is 7 instead of 8 and +9 of add-on armor takes one off Reaction.
		expect(modes('Bastion.chum5')).toEqual([
			'physical 10 + 1d6',
			'ar 10 + 1d6',
			'cold 12 + 3d6',
			'hot 12 + 4d6'
		]);
		// An adept without any device.
		expect(modes('Ghile Mear.chum5')).toEqual(['physical 14 + 2d6']);
	});
});

describe('typed-in stats', () => {
	const modes = (numbers: NpcStats['numbers'], quick: boolean, hurt = 0) => {
		const doc = newCharacter({ buildMethod: 'Karma', metatype: { name: 'Human' } });
		doc.condition.physical = hurt;
		const rules = new RulesIndex(compileRuleset({ base: {} }).bundle);
		const stats = { quick, attributes: {}, numbers, weapons: [] };
		const sheet = withNpcStats(buildSheet(doc, { rules, improvements: [] }), stats);
		return fightNumbers(sheet, stats).modes;
	};

	it.each([true, false])('add an initiative of their own (without a sheet: %s)', (quick) => {
		const numbers = { initiative: 9, dice: 2, physical: 10 };
		expect(modes(numbers, quick)).toEqual({ physical: { value: 9, dice: 2 } });
		expect(modes({ ...numbers, astral: 8 }, quick)).toEqual({
			physical: { value: 9, dice: 2 },
			astral: { value: 8, dice: 3 }
		});
		// Wounds come off each of them.
		expect(modes({ ...numbers, astral: 8, matrix: 12 }, quick, 6)).toEqual({
			physical: { value: 7, dice: 2 },
			astral: { value: 6, dice: 3 },
			ar: { value: 7, dice: 2 },
			cold: { value: 10, dice: 3 },
			hot: { value: 10, dice: 4 }
		});
	});
});
