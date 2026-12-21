// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { newCharacter, type Character } from './character.ts';
import { buildSettings } from './build.ts';
import { collectImprovements } from './collect.ts';
import { applyCommands, type Command } from './commands.ts';
import { essenceLossImprovements, isEssenceLoss } from './essence-loss.ts';
import { improvement, type Improvement } from './improvement.ts';
import { cyberlimbCount, redliner } from './redliner.ts';
import { buildSheet } from './sheet.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

const imp = (type: Improvement['type'], improvedName: string, value: number) =>
	improvement({ type, source: 'Quality', sourceName: 'q', improvedName, value });
const loss = (list: Improvement[]) =>
	Object.fromEntries(list.map((i) => [i.improvedName, [i.min, i.max]]));

describe('Essence loss', () => {
	const base = { metatypeMaximum: 6, improvements: [], created: false };

	it('lowers the maximum by the Essence spent and the minimum from the special start', () => {
		const list = essenceLossImprovements({ ...base, essence: { MAG: 4.2, RES: 4.2, DEP: 4.2 } });
		// 6 - 4.2 = 1.8, rounded up to 2 by StandardRound.
		expect(loss(list)).toEqual({
			MAG: [-2, -2],
			MAGAdept: [-2, -2],
			RES: [-2, -2],
			DEP: [-2, -2]
		});
		expect(list.every(isEssenceLoss)).toBe(true);
		expect(list.every((i) => i.type === 'Attribute' && i.source === 'EssenceLossChargen')).toBe(
			true
		);
		// Essence spent before the special attribute only lowers the maximum.
		const late = essenceLossImprovements({
			...base,
			essenceAtSpecialStart: 5,
			essence: { MAG: 4.2, RES: 6, DEP: 6 }
		});
		expect(loss(late)).toEqual({ MAG: [-1, -2], MAGAdept: [-1, -2], RES: [1, 0], DEP: [1, 0] });
	});

	it('makes nothing at full Essence and rounds Essence first', () => {
		expect(essenceLossImprovements({ ...base, essence: { MAG: 6, RES: 6, DEP: 6 } })).toEqual([]);
		// 5.999 rounds to 6.00 with two decimals, unless rounding is off.
		const nearly = { ...base, essence: { MAG: 5.999, RES: 6, DEP: 6 } };
		expect(essenceLossImprovements(nearly)).toEqual([]);
		expect(
			loss(essenceLossImprovements({ ...nearly, dontRoundEssenceInternally: true })).MAG
		).toEqual([-1, -1]);
	});

	it('applies SpecialAttBurn and SpecialAttTotalBurnMultiplier', () => {
		const essence = { MAG: 2, RES: 6, DEP: 6 };
		// Burn 50: each point of Essence costs half a point. 4 x 0.5 = 2.
		const half = essenceLossImprovements({
			...base,
			essence,
			improvements: [imp('SpecialAttBurn', '', 50)]
		});
		expect(loss(half).MAG).toEqual([-2, -2]);
		const total = essenceLossImprovements({
			...base,
			essence,
			improvements: [imp('SpecialAttTotalBurnMultiplier', '', 25)]
		});
		expect(loss(total).MAG).toEqual([-1, -1]);
	});
});

describe('Redliner', () => {
	const arm = { limbSlot: 'arm', limbSlotCount: 1, children: [] };
	const torso = { limbSlot: 'torso', limbSlotCount: 1, children: [arm] };

	it('counts limbs like Cyberware.GetCyberlimbCount', () => {
		expect(cyberlimbCount(arm)).toBe(1);
		expect(cyberlimbCount(torso)).toBe(1);
		expect(cyberlimbCount(torso, ['torso'])).toBe(1);
		expect(cyberlimbCount({ limbSlot: '', limbSlotCount: 1, children: [arm, arm] })).toBe(2);
	});

	it('gives one point per pair of limbs, at most 2', () => {
		const seekers = ['AGI', 'STR', 'BOX'].map((n) => imp('Seeker', n, 0));
		expect(redliner(seekers, [arm]).count).toBe(0);
		const two = redliner(seekers, [arm, arm]);
		expect(two).toMatchObject({ count: 1, bonus: 1 });
		expect(two.improvements.map((i) => [i.type, i.improvedName, i.value, i.augmented])).toEqual([
			['Attribute', 'AGI', 1, 1],
			['Attribute', 'STR', 1, 1],
			['PhysicalCM', 'BOX', -3, 0]
		]);
		expect(redliner(seekers, [arm, arm, arm, arm, arm, arm]).count).toBe(2);
		// Skulls and torsos do not count.
		const bare = { limbSlot: 'torso', limbSlotCount: 1, children: [] };
		expect(redliner(seekers, [bare, { ...bare, limbSlot: 'skull' }]).count).toBe(0);
		// A limb on an excluded torso still counts.
		expect(redliner(seekers, [torso, arm]).count).toBe(1);
		// A seeker for WIL gives no cyberlimb bonus.
		expect(redliner([imp('Seeker', 'WIL', 0)], [arm, arm]).bonus).toBe(0);
	});
});

describe.skipIf(!haveCharacters)('Essence loss and Redliner on a sheet', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `el-${++n}` };
	const human = { name: 'Human', category: 'Metahuman' };
	const sheetOf = (doc: Character, cmds: Command[]) => {
		const d = applyCommands(doc, cmds, ctx);
		const { improvements } = collectImprovements(d, rules);
		return buildSheet(d, { rules, improvements });
	};
	const attr = (s: ReturnType<typeof sheetOf>, abbrev: string) =>
		[...s.attributes, ...s.specialAttributes].find((a) => a.abbrev === abbrev)!;

	it('takes Magic away for the Essence an implant costs', () => {
		const mage = applyCommands(
			newCharacter({ buildMethod: 'Priority', metatype: human }),
			[
				{ type: 'setPriority', category: 'special', value: 'A' },
				{ type: 'setTalent', talent: 'Magician' },
				{ type: 'setAttribute', abbrev: 'MAG', base: 2 }
			],
			ctx
		);
		const before = attr(sheetOf(mage, []), 'MAG');
		expect(before.totalMaximum).toBe(6);
		// Wired Reflexes 1 costs 2 Essence: the maximum and minimum both drop by 2.
		const wired = sheetOf(mage, [
			{ type: 'addItem', kind: 'cyberware', name: 'Wired Reflexes', rating: 1 }
		]);
		expect(wired.essence).toBe(4);
		const mag = attr(wired, 'MAG');
		expect(mag.totalMaximum).toBe(4);
		expect(mag.totalMinimum).toBe(Math.max(0, before.totalMinimum - 2));
		expect(mag.totalValue).toBe(Math.min(before.totalValue, 4));
		// A saved copy of the loss is replaced, not added to.
		const { improvements } = collectImprovements(
			applyCommands(mage, [{ type: 'addItem', kind: 'cyberware', name: 'Datajack' }], ctx),
			rules
		);
		const stale = improvement({
			type: 'Attribute',
			source: 'EssenceLossChargen',
			sourceName: '',
			improvedName: 'MAG',
			min: -5,
			max: -5
		});
		const d = applyCommands(mage, [{ type: 'addItem', kind: 'cyberware', name: 'Datajack' }], ctx);
		const sheet = buildSheet(d, { rules, improvements: [...improvements, stale] });
		expect(attr(sheet, 'MAG').totalMaximum).toBe(5);
	});

	it('gives Redliner its attribute, limb and box changes', () => {
		const d = newCharacter({ buildMethod: 'Karma', metatype: human });
		const limbs: Command[] = [
			{ type: 'addItem', kind: 'cyberware', name: 'Obvious Full Arm', extra: 'Left' },
			{ type: 'addItem', kind: 'cyberware', name: 'Obvious Full Arm', extra: 'Right' }
		];
		const plain = sheetOf(d, limbs);
		const red = sheetOf(d, [{ type: 'addItem', kind: 'quality', name: 'Redliner' }, ...limbs]);
		expect(red.derived.physicalCM).toBe(plain.derived.physicalCM - 3);
		// Each arm gets +1 from the Redliner bonus and the meat gets +1 augmented, so STR
		// goes from (3 + 3 + 4 x 1) / 6 = 2 to (4 + 4 + 4 x 2) / 6 = 3.
		expect(attr(plain, 'STR').totalValue).toBe(2);
		expect(attr(red, 'STR').totalValue).toBe(3);
	});

	it('reads the sheet options from the settings file', () => {
		const d = newCharacter({ buildMethod: 'Priority', metatype: human });
		expect(buildSettings(d, rules).sheet).toEqual({
			essenceDecimals: 2,
			dontRoundEssenceInternally: false,
			limbCount: 6,
			excludeLimbSlots: [],
			cyberlimbAttributeBonusCap: 4,
			dontUseCyberlimbCalculation: false,
			freeMartialArtSpecialization: false,
			redlinerExcludes: ['skull', 'torso']
		});
		// A caller's settings still win: with the cyberlimb calculation off, arms leave STR alone.
		const arms = applyCommands(
			d,
			[
				{ type: 'addItem', kind: 'cyberware', name: 'Obvious Full Arm', extra: 'Left' },
				{ type: 'addItem', kind: 'cyberware', name: 'Obvious Full Arm', extra: 'Right' }
			],
			ctx
		);
		const { improvements } = collectImprovements(arms, rules);
		const off = buildSheet(arms, {
			rules,
			improvements,
			settings: { dontUseCyberlimbCalculation: true }
		});
		expect(attr(off, 'STR').totalValue).toBe(1);
		// A limb count of 2 makes the two arms the whole body: STR is the arms' 3.
		const two = buildSheet(arms, { rules, improvements, settings: { limbCount: 2 } });
		expect(attr(two, 'STR').totalValue).toBe(3);
	});
});
