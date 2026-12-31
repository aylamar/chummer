// SPDX-License-Identifier: GPL-3.0-or-later
import { RulesIndex } from '@chummer/data';
import { describe, expect, it } from 'vitest';
import { checkBuild } from './build.ts';
import { applyCareerCommands, balances } from './career.ts';
import { newCharacter, type Character, type Gear } from './character.ts';
import { collectImprovements } from './collect.ts';
import { applyCommands, CommandError, type Command } from './commands.ts';
import { spiritOptions } from './spirits.ts';
import { focusBindingKarma, focusStates, spiritKarma } from './foci.ts';
import type { Improvement } from './improvement.ts';
import { buildSheet } from './sheet.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

const gear = (name: string, rating: number) => ({ name, rating }) as Gear;

describe('focus and spirit karma', () => {
	const mult = { 'Power Focus': 6, 'Weapon Focus': 3, 'Spellcasting Focus': 2 };
	it('multiplies the rating by the focus type, less for individualized foci', () => {
		expect(focusBindingKarma(gear('Power Focus', 2), mult)).toBe(12);
		expect(focusBindingKarma(gear('Spellcasting Focus (Combat)', 3), mult)).toBe(6);
		expect(focusBindingKarma(gear('Weapon Focus, Individualized, Complete', 2), mult)).toBe(4);
		expect(focusBindingKarma(gear('Weapon Focus, Individualized, Partial', 2), mult)).toBe(5);
		expect(focusBindingKarma(gear('Mystery Focus', 4), mult)).toBe(4);
	});
	it('applies focus binding improvements, matching a target against the extra', () => {
		const imp = (type: string, value: number, target = '', enabled = true) =>
			({ type, improvedName: 'Power Focus', value, target, enabled }) as Improvement;
		const focus = { ...gear('Power Focus', 2), extra: 'Agility' } as Gear;
		expect(focusBindingKarma(focus, mult, [imp('FocusBindingKarmaCost', -2)])).toBe(10);
		expect(focusBindingKarma(focus, mult, [imp('FocusBindingKarmaMultiplier', -1)])).toBe(10);
		expect(
			focusBindingKarma(focus, mult, [imp('FocusBindingKarmaCost', -2, 'Agility, Body')])
		).toBe(10);
		expect(focusBindingKarma(focus, mult, [imp('FocusBindingKarmaCost', -2, 'Logic')])).toBe(12);
		expect(focusBindingKarma(focus, mult, [imp('FocusBindingKarmaCost', -2, '', false)])).toBe(12);
		expect(
			focusBindingKarma(gear('Power Focus', 2), mult, [imp('FocusBindingKarmaCost', -2, 'Agility')])
		).toBe(12);
		expect(
			focusBindingKarma(gear('Weapon Focus', 2), mult, [imp('FocusBindingKarmaCost', -2)])
		).toBe(6);
	});
	it('charges services, and Force for fettered spirits', () => {
		const doc = {
			spirits: [
				{ kind: 'Spirit', services: 3, force: 4, fettered: true },
				{ kind: 'Spirit', services: 2, force: 4, fettered: false },
				{ kind: 'Sprite', services: 2, force: 3, fettered: true }
			]
		} as unknown as Character;
		expect(spiritKarma(doc, { spirit: 1, spiritFettering: 3 })).toEqual({
			spirits: 17,
			sprites: 2
		});
	});
});

describe.skipIf(!haveCharacters)('spirits and foci in the builder', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `f-${++n}` };
	const human = { name: 'Human', category: 'Metahuman' };
	const check = (doc: Character) => {
		const improvements = collectImprovements(doc, rules).improvements;
		return checkBuild(doc, {
			rules,
			improvements,
			sheet: buildSheet(doc, { rules, improvements })
		});
	};
	const mage = (more: Command[] = []) =>
		applyCommands(
			newCharacter({ buildMethod: 'Karma', metatype: human }),
			[
				{ type: 'addItem', kind: 'quality', name: 'Magician' },
				{ type: 'setTradition', name: 'Hermetic' },
				...more
			],
			ctx
		);

	it('binds the tradition spirits, with karma and limits', () => {
		expect(spiritOptions(mage(), rules)).toEqual({
			kind: 'Spirit',
			names: [
				'Spirit of Fire',
				'Spirit of Air',
				'Spirit of Man',
				'Spirit of Water',
				'Spirit of Earth'
			],
			custom: []
		});
		expect(() =>
			mage([{ type: 'addSpirit', name: 'Spirit of Beasts', force: 1, services: 1 }])
		).toThrow(CommandError);
		let doc = mage([
			{ type: 'addSpirit', name: 'Spirit of Fire', force: 3, services: 2, fettered: true }
		]);
		const id = doc.spirits[0]!.id;
		let build = check(doc);
		expect(build.karmaSpent).toContainEqual({ label: 'Spirits', karma: 2 + 3 * 3 });
		// MAG 1 at the start: Force 3 is too much.
		expect(build.problems.join()).toContain('Spirit of Fire has Force 3, more than MAG 1.');
		doc = applyCommands(
			doc,
			[{ type: 'updateSpirit', id, force: 1, fettered: false, services: 4 }],
			ctx
		);
		build = check(doc);
		expect(build.karmaSpent).toContainEqual({ label: 'Spirits', karma: 4 });
		expect(build.problems.join()).not.toContain('Force');
		expect(() => applyCommands(doc, [{ type: 'updateSpirit', id: 'nope' }], ctx)).toThrow(
			CommandError
		);
		doc = applyCommands(doc, [{ type: 'updateSpirit', id, linkedCharacter: 'char-1' }], ctx);
		expect(doc.spirits[0]!.linkedCharacter).toBe('char-1');
		doc = applyCommands(doc, [{ type: 'updateSpirit', id, linkedCharacter: null }], ctx);
		expect(doc.spirits[0]!.linkedCharacter).toBeUndefined();
		expect(() =>
			applyCommands(doc, [{ type: 'updateSpirit', id, linkedCharacter: '../x' }], ctx)
		).toThrow('not a character id');
		doc = applyCommands(doc, [{ type: 'removeSpirit', id }], ctx);
		expect(doc.spirits).toEqual([]);
	});

	it('lists sprites for technomancers and counts them against CHA', () => {
		const techno = applyCommands(
			newCharacter({ buildMethod: 'Karma', metatype: human }),
			[{ type: 'addItem', kind: 'quality', name: 'Technomancer' }],
			ctx
		);
		const options = spiritOptions(techno, rules);
		expect(options.kind).toBe('Sprite');
		expect(options.names).toContain('Crack Sprite');
		const add: Command = { type: 'addSpirit', name: 'Crack Sprite', force: 1, services: 1 };
		const doc = applyCommands(techno, [add, add], ctx);
		const build = check(doc);
		expect(build.karmaSpent).toContainEqual({ label: 'Sprites', karma: 2 });
		expect(build.problems.join()).toContain('2 registered sprites, more than CHA 1 allows.');
	});

	it('bonds foci, charges karma and unbonds when the gear goes', () => {
		let doc = mage([{ type: 'addItem', kind: 'gear', name: 'Power Focus', rating: 2 }]);
		const focus = doc.gear[0]!;
		expect(() => applyCommands(doc, [{ type: 'bondFocus', gearId: 'nope' }], ctx)).toThrow(
			'Only a focus can be bonded.'
		);
		doc = applyCommands(doc, [{ type: 'bondFocus', gearId: focus.id }], ctx);
		expect(doc.gear[0]!.bonded).toBe(true);
		expect(() => applyCommands(doc, [{ type: 'bondFocus', gearId: focus.id }], ctx)).toThrow(
			'Power Focus is bonded.'
		);
		expect(check(doc).karmaSpent).toContainEqual({ label: 'Foci', karma: 12 });
		const unbonded = applyCommands(doc, [{ type: 'unbondFocus', gearId: focus.id }], ctx);
		expect(unbonded.foci).toEqual([]);
		expect(unbonded.gear[0]!.bonded).toBe(false);
		doc = applyCommands(doc, [{ type: 'removeItem', kind: 'gear', id: focus.id }], ctx);
		expect(doc.foci).toEqual([]);
	});

	it('stacks foci, bonds the stack for the sum of their karma, and applies them', () => {
		let doc = mage([
			{ type: 'addItem', kind: 'gear', name: 'Power Focus', rating: 2 },
			{ type: 'addItem', kind: 'gear', name: 'Masking Focus', rating: 3 },
			{ type: 'addItem', kind: 'gear', name: 'Power Focus', rating: 5 }
		]);
		const [power, masking, big] = doc.gear;
		const nuyenBefore = check(doc).pools.nuyen.used;
		const stack = (ids: string[]) =>
			applyCommands(doc, [{ type: 'createStackedFocus', gearIds: ids }], ctx);
		expect(() => stack([power!.id])).toThrow('A stacked focus needs at least two foci.');
		expect(() => stack([power!.id, big!.id])).toThrow('may not pass 6');
		expect(() => stack([power!.id, 'nope'])).toThrow(CommandError);
		doc = stack([power!.id, masking!.id]);
		expect(doc.gear.map((g) => g.name)).toEqual([
			'Power Focus',
			'Stacked Focus: Power Focus, Masking Focus'
		]);
		expect(doc.stackedFoci[0]!.gear.map((g) => g.rating)).toEqual([2, 3]);
		// The foci still cost what they did.
		expect(check(doc).pools.nuyen.used).toBe(nuyenBefore);
		const id = doc.stackedFoci[0]!.id;
		const before = collectImprovements(doc, rules).improvements.length;
		doc = applyCommands(doc, [{ type: 'bondStackedFocus', id }], ctx);
		// Power Focus 2 x 6 + Masking Focus 3 x 3.
		expect(check(doc).karmaSpent).toContainEqual({ label: 'Foci', karma: 21 });
		const imps = collectImprovements(doc, rules).improvements;
		expect(imps.length).toBeGreaterThan(before);
		expect(imps.some((i) => i.source === 'StackedFocus' && i.sourceName === id)).toBe(true);
		expect(() => applyCommands(doc, [{ type: 'bondStackedFocus', id }], ctx)).toThrow(CommandError);
		expect(
			applyCommands(doc, [{ type: 'unbondStackedFocus', id }], ctx).stackedFoci[0]!.bonded
		).toBe(false);
		doc = applyCommands(
			doc,
			[{ type: 'removeItem', kind: 'gear', id: doc.stackedFoci[0]!.gearId }],
			ctx
		);
		expect(doc.stackedFoci).toEqual([]);
	});

	it('charges karma for bonding a stack in career mode, and undoes it once', () => {
		let doc = mage([
			{ type: 'addItem', kind: 'gear', name: 'Power Focus', rating: 2 },
			{ type: 'addItem', kind: 'gear', name: 'Masking Focus', rating: 3 }
		]);
		doc = applyCommands(
			doc,
			[{ type: 'createStackedFocus', gearIds: doc.gear.map((g) => g.id) }],
			ctx
		);
		const { id } = doc.stackedFoci[0]!;
		const bond = { type: 'bondStackedFocus', id } as const;
		const career = { ...doc, created: true };
		expect(() => applyCareerCommands(career, [bond], ctx)).toThrow(CommandError);

		const paid = applyCareerCommands(
			career,
			[{ type: 'addExpense', kind: 'Karma', amount: 30, reason: 'Run' }, bond],
			ctx
		);
		expect(balances(paid).karma - balances(career).karma).toBe(30 - 21);
		expect(paid.stackedFoci[0]!.bonded).toBe(true);
		const index = paid.expenses.findIndex((e) => e.undo?.kind === 'BindStackedFocus');
		expect(paid.expenses[index]!.reason).toBe('Bond Stacked Focus: Power Focus, Masking Focus');

		const undone = applyCareerCommands(paid, [{ type: 'undoExpense', index }], ctx);
		expect(balances(undone).karma - balances(career).karma).toBe(30);
		expect(undone.stackedFoci[0]!.bonded).toBe(false);
		// Unbonded by hand first: there is nothing left to give the karma back for.
		const byHand = applyCareerCommands(paid, [{ type: 'unbondStackedFocus', id }], ctx);
		expect(() => applyCareerCommands(byHand, [{ type: 'undoExpense', index }], ctx)).toThrow(
			'cannot be undone here'
		);
	});
});

describe('focusStates', () => {
	it('needs a focus to be bonded and equipped, with what it sits in', () => {
		const focus = (id: string, on = true) => ({
			id,
			sourceId: '',
			name: 'Power Focus',
			category: 'Foci',
			bonded: true,
			equipped: on
		});
		const doc = newCharacter({
			buildMethod: 'Priority',
			metatype: { sourceId: '', name: 'Human' },
			gear: [
				focus('F1'),
				{ ...focus('f2'), bonded: false },
				{ id: 'bag', sourceId: '', name: 'Bag', equipped: false, children: [focus('f3')] }
			],
			armor: [{ id: 'a', sourceId: '', name: 'Coat', equipped: false, gear: [focus('f4')] }],
			cyberware: [
				{
					id: 'c',
					sourceId: '',
					name: 'Arm',
					children: [{ id: 'c2', sourceId: '', name: 'Part', gear: [focus('f5')] }]
				}
			]
		} as Parameters<typeof newCharacter>[0]);
		expect(focusStates(doc).map((f) => [f.keys[0], f.active])).toEqual([
			['Gear|f1', true],
			['Gear|f2', false],
			['Gear|f3', false],
			['Gear|f4', false],
			['Gear|f5', true]
		]);
	});
});
