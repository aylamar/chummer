// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { newCharacter, type Character } from './character.ts';
import { applyCommand, applyCommands, CommandError, type Command } from './commands.ts';
import { applyCareerCommand } from './career.ts';
import { collectImprovements } from './collect.ts';
import { improvement } from './improvement.ts';
import { buildSheet } from './sheet.ts';
import { sustainingPenalty } from './effects.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

const sustained = (force: number, self = true, kind: 'Spell' | 'CritterPower' = 'Spell') => ({
	id: `s${force}-${Math.random()}`,
	kind,
	objectId: 'x',
	force,
	netHits: 0,
	self
});

describe('sustainingPenalty (Character.RefreshSustainingPenaltiesAsync)', () => {
	it('costs dice per self-sustained spell, never for critter powers or foci', () => {
		expect(sustainingPenalty([sustained(3), sustained(4)], [], 2)).toBe(-4);
		expect(
			sustainingPenalty([sustained(3, false), sustained(2, true, 'CritterPower')], [], 2)
		).toBe(0);
	});

	it('lets PenaltyFreeSustain cover the strongest spells it can hold', () => {
		const free = (force: number, rating: number) =>
			improvement({
				type: 'PenaltyFreeSustain',
				source: 'Quality',
				sourceName: 'q',
				value: force,
				rating
			});
		// One free sustain up to Force 4: covers the Force 4 spell, not the Force 6 one.
		expect(sustainingPenalty([sustained(6), sustained(4), sustained(2)], [free(4, 1)], 2)).toBe(-4);
		// The weak bonus takes the Force 2 spell, the strong one the Force 6 spell.
		expect(sustainingPenalty([sustained(6), sustained(2)], [free(2, 1), free(6, 1)], 2)).toBe(0);
	});
});

describe.skipIf(!haveCharacters)('custom effects', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `e-${++n}` };
	const start = (cmds: Command[]): Character =>
		applyCommands(
			newCharacter({ buildMethod: 'Karma', metatype: { name: 'Human', category: 'Metahuman' } }),
			cmds,
			ctx
		);
	const sheet = (doc: Character) =>
		buildSheet(doc, { rules, improvements: collectImprovements(doc, rules).improvements });

	it('applies custom improvements, and only while enabled', () => {
		let doc = start([{ type: 'setAttribute', abbrev: 'BOD', base: 2 }]);
		const before = sheet(doc).derived.physicalCM;
		doc = applyCommand(
			doc,
			{
				type: 'addCustomImprovement',
				improvement: { name: 'Toughness drill', type: 'PhysicalCM', value: 2 }
			},
			ctx
		);
		const id = doc.customImprovements[0]!.id;
		expect(sheet(doc).derived.physicalCM).toBe(before + 2);
		expect(sheet(doc).customImprovements[0]).toMatchObject({ name: 'Toughness drill', value: 2 });
		doc = applyCommand(
			doc,
			{ type: 'updateCustomImprovement', id, improvement: { enabled: false } },
			ctx
		);
		expect(sheet(doc).derived.physicalCM).toBe(before);
		doc = applyCommand(doc, { type: 'removeCustomImprovement', id }, ctx);
		expect(doc.customImprovements).toEqual([]);
		expect(() =>
			applyCommand(
				doc,
				{ type: 'addCustomImprovement', improvement: { name: 'x', type: 'NotAType' } },
				ctx
			)
		).toThrow(CommandError);
		expect(() =>
			applyCommand(doc, { type: 'updateCustomImprovement', id: 'nope', improvement: {} }, ctx)
		).toThrow(CommandError);
	});

	it('lists custom and item limit modifiers without adding them to the limit', () => {
		let doc = start([{ type: 'addItem', kind: 'gear', name: 'Medkit', rating: 4 }]);
		const social = sheet(doc).derived.limitSocial;
		doc = applyCommand(
			doc,
			{
				type: 'addLimitModifier',
				name: 'Formal wear',
				limit: 'Social',
				bonus: 1,
				condition: 'At high society events'
			},
			ctx
		);
		const s = sheet(doc);
		expect(s.derived.limitSocial).toBe(social);
		expect(s.limitModifiers).toEqual([
			expect.objectContaining({ name: 'Formal wear', limit: 'Social', bonus: 1, custom: true }),
			expect.objectContaining({ name: 'Medkit', limit: 'Mental', bonus: 4, custom: false })
		]);
		expect(() =>
			applyCommand(doc, { type: 'addLimitModifier', name: 'x', limit: 'Edge', bonus: 1 }, ctx)
		).toThrow(CommandError);
		expect(() =>
			applyCommand(doc, { type: 'addLimitModifier', name: ' ', limit: 'Social', bonus: 1 }, ctx)
		).toThrow(CommandError);
		doc = applyCommand(doc, { type: 'removeLimitModifier', id: doc.limitModifiers[0]!.id }, ctx);
		expect(doc.limitModifiers).toEqual([]);
	});

	it('leaves the limit empty when a saved improvement names it by id', () => {
		const saved = improvement({
			type: 'LimitModifier',
			source: 'Armor',
			sourceName: 'mask',
			improvedName: '57d0a1e6-2e70-428e-ad03-da471ba71f8e',
			value: 2,
			condition: 'Must be visible'
		});
		const doc = start([]);
		expect(buildSheet(doc, { rules, improvements: [saved] }).limitModifiers).toEqual([
			expect.objectContaining({ limit: '', bonus: 2, condition: 'Must be visible' })
		]);
	});

	it('sustains spells for a dice penalty on skills, free in career mode', () => {
		let doc = start([
			{ type: 'addItem', kind: 'quality', name: 'Magician' },
			{ type: 'addItem', kind: 'spell', name: 'Armor' },
			{ type: 'setSkill', name: 'Perception', base: 3 }
		]);
		doc = { ...doc, created: true };
		const spell = doc.spells[0]!;
		const pool = () => sheet(doc).skills.find((s) => s.name === 'Perception')!.pool;
		const before = pool();
		doc = applyCareerCommand(
			doc,
			{ type: 'sustain', kind: 'Spell', objectId: spell.id, force: 4, netHits: 2 },
			ctx
		);
		const s = sheet(doc);
		expect(s.sustainingPenalty).toBe(-2);
		expect(s.sustained[0]).toMatchObject({ name: 'Armor', force: 4, netHits: 2, self: true });
		expect(pool()).toBe(before - 2);
		const id = doc.sustained[0]!.id;
		doc = applyCommand(doc, { type: 'updateSustained', id, self: false, force: 5 }, ctx);
		expect(sheet(doc).sustainingPenalty).toBe(0);
		expect(() =>
			applyCommand(doc, { type: 'sustain', kind: 'Spell', objectId: 'nope' }, ctx)
		).toThrow(CommandError);
		expect(() =>
			applyCommand(doc, { type: 'sustain', kind: 'Ritual', objectId: spell.id }, ctx)
		).toThrow(CommandError);
		expect(() => applyCommand(doc, { type: 'updateSustained', id: 'nope' }, ctx)).toThrow(
			CommandError
		);
		doc = applyCommand(doc, { type: 'removeItem', kind: 'spell', id: spell.id }, ctx);
		expect(doc.sustained).toEqual([]);
		doc = applyCommand(
			applyCommand(doc, { type: 'addItem', kind: 'spell', name: 'Armor' }, ctx),
			{ type: 'sustain', kind: 'Spell', objectId: doc.spells.at(-1)?.id ?? `e-${n}` },
			ctx
		);
		doc = applyCommand(doc, { type: 'dropSustained', id: doc.sustained[0]!.id }, ctx);
		expect(doc.sustained).toEqual([]);
	});

	it('rejects malformed custom effects', () => {
		const doc = start([]);
		const bad: Command[] = [
			{ type: 'addCustomImprovement', improvement: { name: 'x' } as never },
			{
				type: 'addCustomImprovement',
				improvement: { name: 3 as unknown as string, type: 'PhysicalCM' }
			},
			{ type: 'addCustomImprovement', improvement: { name: 'x', type: 'PhysicalCM', value: NaN } },
			{ type: 'addLimitModifier', name: 'x', limit: 'Social', bonus: 1.5 },
			{ type: 'sustain', kind: 'ComplexForm', objectId: 'nope' },
			{ type: 'sustain', kind: 'CritterPower', objectId: 'nope' }
		];
		for (const cmd of bad) expect(() => applyCommand(doc, cmd, ctx)).toThrow(CommandError);
		const ok = applyCommand(
			doc,
			{
				type: 'addCustomImprovement',
				improvement: {
					name: 'Notes only',
					type: 'Initiative',
					improvedName: 'x',
					value: 1,
					min: 1,
					max: 2,
					augmented: 1,
					augmentedMax: 2,
					rating: 1,
					uniqueName: '',
					condition: 'c',
					group: 'g',
					notes: 'kept'
				}
			},
			ctx
		);
		expect(ok.customImprovements[0]).toMatchObject({ improvedName: 'x', notes: 'kept' });
	});
});
