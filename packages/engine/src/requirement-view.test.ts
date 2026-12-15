// SPDX-License-Identifier: GPL-3.0-or-later
import { RulesIndex } from '@chummer/data';
import { describe, expect, it } from 'vitest';
import { newCharacter, type Character } from './character.ts';
import { applyCommands, CommandError, type Command } from './commands.ts';
import { improvement } from './improvement.ts';
import { itemPrompt } from './prompts.ts';
import { limbCount, requirementParent, requirementView } from './requirement-view.ts';
import { requirementsMet } from './requirements.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe('limb counts', () => {
	it('ports Character.LimbCount', () => {
		expect(limbCount([], '')).toBe(6);
		expect(limbCount([], 'arm')).toBe(2);
		expect(limbCount([], 'skull')).toBe(1);
		const extra = improvement({
			source: 'Quality',
			sourceName: 'x',
			type: 'AddLimb',
			improvedName: 'arm',
			value: 1
		});
		expect(limbCount([extra], 'arm')).toBe(3);
		expect(limbCount([extra], '', 4)).toBe(5);
	});
});

describe.skipIf(!haveCharacters)('requirements when adding items', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `id-${++n}` };
	const human = { name: 'Human', category: 'Metahuman' };
	const apply = (doc: Character, cmds: Command[]) => applyCommands(doc, cmds, ctx);
	const karma = () => newCharacter({ buildMethod: 'Karma', metatype: human });

	it('refuses an item whose requirements are not met', () => {
		expect(() =>
			apply(karma(), [{ type: 'addItem', kind: 'quality', name: 'Mentor Spirit' }])
		).toThrow(CommandError);
		expect(() =>
			apply(karma(), [{ type: 'addItem', kind: 'quality', name: 'Mentor Spirit' }])
		).toThrow(/One of: Quality: Adept/);
	});

	it('counts the quality a priority talent grants', () => {
		const doc = apply(newCharacter({ buildMethod: 'Priority', metatype: human }), [
			{ type: 'setPriority', category: 'special', value: 'B' },
			{ type: 'setTalent', talent: 'Adept', skills: ['Blades'] },
			{ type: 'addItem', kind: 'quality', name: 'Mentor Spirit' }
		]);
		expect(doc.qualities.map((q) => q.name)).toEqual(['Mentor Spirit']);
		expect(requirementView(doc, rules).qualities?.map((q) => q.name)).toContain('Adept');
	});

	it('asks for the side of a limb and limits limbs to one a side', () => {
		const doc = karma();
		const arm = rules.find('cyberware', '', 'Obvious Full Arm')!.node;
		expect(itemPrompt(arm, doc, rules)).toEqual({
			kind: 'choice',
			label: 'Side',
			options: ['Left', 'Right']
		});
		expect(itemPrompt(arm, doc, rules, { parentSide: 'Left' })).toBeUndefined();
		const add = (extra?: string): Command => ({
			type: 'addItem',
			kind: 'cyberware',
			name: 'Obvious Full Arm',
			extra
		});
		expect(() => apply(doc, [add()])).toThrow(/Choose a side/);
		const one = apply(doc, [add('Left')]);
		expect(one.cyberware[0]).toMatchObject({ location: 'Left', extra: undefined });
		// Only the right side is left: it is taken without asking, and Left is refused.
		expect(() => apply(one, [add('Left')])).toThrow('Choose a side for Obvious Full Arm.');
		const two = apply(one, [add()]);
		expect(two.cyberware[1]).toMatchObject({ location: 'Right' });
		expect(() => apply(two, [add('Right')])).toThrow(
			'Obvious Full Arm has no side to choose here.'
		);
	});

	it('gives parts that go on a side the side of their limb', () => {
		const doc = apply(karma(), [
			{ type: 'addItem', kind: 'cyberware', name: 'Obvious Full Arm', extra: 'Right' }
		]);
		const parentId = doc.cyberware[0]!.id;
		const out = apply(doc, [
			{ type: 'addItem', kind: 'cyberware', name: 'Obvious Hand, Modular', parentId }
		]);
		expect(out.cyberware[0]!.children.at(-1)?.location).toBe('Right');
	});

	it('reads special modifications from accessories and the limit from improvements', () => {
		const doc = apply(karma(), [{ type: 'addItem', kind: 'weapon', name: 'Ares Predator V' }]);
		const mod = rules.find('accessory', '', 'Special Modification: Improved Accuracy')!.node;
		const view = requirementView(doc, rules);
		expect(view.specialModificationLimit).toBe(0);
		expect(requirementsMet(mod, view).met).toBe(false);
		const limit = improvement({
			source: 'Quality',
			sourceName: 'x',
			type: 'SpecialModificationLimit',
			value: 2
		});
		const raised = requirementView(doc, rules, { improvements: [limit] });
		expect(raised.specialModificationLimit).toBe(2);
		expect(raised.weapons?.[0]).toMatchObject({ name: 'Ares Predator V', specialModifications: 0 });
		expect(requirementsMet(mod, raised).met).toBe(true);
	});

	it('describes the parent a child item goes into', () => {
		const doc = apply(karma(), [
			{ type: 'addItem', kind: 'weapon', name: 'Ares Predator V' },
			{ type: 'addItem', kind: 'armor', name: 'Armor Jacket' },
			{ type: 'addItem', kind: 'vehicle', name: 'Dodge Scoot (Scooter)' },
			{ type: 'addItem', kind: 'gear', name: 'Meta Link' },
			{ type: 'addItem', kind: 'cyberware', name: 'Obvious Full Arm', extra: 'Left' }
		]);
		expect(requirementParent(doc, rules, 'accessory', doc.weapons[0]!.id)?.kind).toBe('weapon');
		expect(requirementParent(doc, rules, 'armorMod', doc.armor[0]!.id)?.kind).toBe('armor');
		expect(requirementParent(doc, rules, 'vehicleMod', doc.vehicles[0]!.id)?.kind).toBe('vehicle');
		expect(requirementParent(doc, rules, 'gear', doc.gear[0]!.id)?.kind).toBe('gear');
		expect(requirementParent(doc, rules, 'cyberware', doc.cyberware[0]!.id)?.kind).toBe(
			'cyberware'
		);
		expect(requirementParent(doc, rules, 'gear', 'nope')).toBeUndefined();
		expect(requirementParent(doc, rules, 'spell', doc.gear[0]!.id)).toBeUndefined();
		expect(requirementParent(doc, rules, 'gear', undefined)).toBeUndefined();
	});

	it('fills the view from the document', () => {
		const doc = apply(karma(), [
			{ type: 'addItem', kind: 'quality', name: 'Magician' },
			{ type: 'setTradition', name: 'Hermetic' },
			{ type: 'addItem', kind: 'spell', name: 'Manabolt' }
		] as Command[]);
		const view = requirementView(doc, rules);
		expect(view.magEnabled).toBe(true);
		expect(view.tradition?.name).toBe('Hermetic');
		expect(view.spells?.[0]).toMatchObject({ name: 'Manabolt', category: 'Combat' });
		expect(view.spells?.[0]?.descriptors.length).toBeGreaterThan(0);
		expect(view.attribute('BOD')?.value).toBe(1);
		expect(view.limbCount?.('leg')).toBe(2);
		expect(view.careerKarma).toBe(0);
		expect(view.usesPriorityTables).toBe(false);
	});
});
