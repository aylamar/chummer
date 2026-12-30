// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { checkBuild, karmaForLevels, PRIORITY_VALUE } from './build.ts';
import { newCharacter, type Character } from './character.ts';
import { collectImprovements } from './collect.ts';
import { applyCommands, CommandError, hardProblems, type Command } from './commands.ts';
import { buildSheet } from './sheet.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe('karmaForLevels', () => {
	it('charges each level times the multiplier, with a flat cost for a new skill', () => {
		expect(karmaForLevels(3, 5, 5)).toBe(45);
		expect(karmaForLevels(0, 3, 2, 2)).toBe(2 + 4 + 6);
		expect(karmaForLevels(4, 4, 5)).toBe(0);
		expect(PRIORITY_VALUE.A).toBe(4);
	});
});

describe.skipIf(!haveCharacters)('building characters with commands', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `id-${++n}` };
	const run = (doc: Character, cmds: Command[]) => {
		const next = applyCommands(doc, cmds, ctx);
		const { improvements } = collectImprovements(next, rules);
		const sheet = buildSheet(next, { rules, improvements });
		return {
			doc: next,
			sheet,
			build: checkBuild(next, { rules, improvements, sheet }),
			hard: hardProblems(next, { rules, improvements, sheet })
		};
	};
	const human = { name: 'Human', category: 'Metahuman' };

	it('builds a legal priority street samurai', () => {
		const start = newCharacter({ buildMethod: 'Priority', metatype: human });
		const r = run(start, [
			{ type: 'setIdentity', field: 'name', value: 'Razor' },
			{ type: 'setMetatype', name: 'Human' },
			{ type: 'setPriority', category: 'metatype', value: 'D' },
			{ type: 'setPriority', category: 'attributes', value: 'A' },
			{ type: 'setPriority', category: 'special', value: 'E' },
			{ type: 'setPriority', category: 'skills', value: 'B' },
			{ type: 'setPriority', category: 'resources', value: 'C' },
			...(
				[
					['BOD', 4],
					['AGI', 5],
					['REA', 4],
					['STR', 3],
					['CHA', 1],
					['INT', 3],
					['LOG', 2],
					['WIL', 2]
				] as const
			).map(([abbrev, base]): Command => ({ type: 'setAttribute', abbrev, base })),
			{ type: 'setAttribute', abbrev: 'EDG', base: 1 },
			...(
				[
					['Automatics', 5],
					['Pistols', 5],
					['Blades', 4],
					['Perception', 4],
					['Sneaking', 4],
					['Running', 2],
					['Etiquette', 3],
					['Intimidation', 3]
				] as const
			).map(([name, base]): Command => ({ type: 'setSkill', name, base })),
			{ type: 'addSpecialization', skill: 'Pistols', name: 'Semi-Automatics' },
			{ type: 'addKnowledgeSkill', name: 'English', kind: 'Language', native: true },
			{ type: 'addKnowledgeSkill', name: 'Street Gangs', kind: 'Street' },
			{ type: 'addItem', kind: 'quality', name: 'Ambidextrous' },
			{ type: 'addItem', kind: 'weapon', name: 'Ares Predator V' },
			{ type: 'addItem', kind: 'armor', name: 'Armor Jacket' },
			{ type: 'addItem', kind: 'cyberware', name: 'Wired Reflexes', rating: 1 },
			{ type: 'addItem', kind: 'gear', name: 'Medkit', rating: 3 },
			{ type: 'addItem', kind: 'lifestyle', name: 'Low', extra: 'Crash pad' },
			{ type: 'addContact', name: 'Fixer', connection: 3, loyalty: 3 }
		]);
		const street = r.doc.knowledgeSkills.find((k) => k.name === 'Street Gangs')!;
		const r2 = run(r.doc, [{ type: 'setKnowledgeSkill', id: street.id, base: 4 }]);
		expect(r2.hard).toEqual([]);
		expect(r2.build.problems).toEqual([]);
		expect(r2.build.pools.attributes).toMatchObject({ used: 24, available: 24 });
		expect(r2.build.pools.skills).toMatchObject({ used: 31, available: 36 });
		expect(r2.build.pools.karma.used).toBe(4);
		expect(r2.build.pools.nuyen.used).toBeGreaterThan(40_000);
		expect(r2.sheet.derived.initiativeDice).toBe(2);
		expect(r2.sheet.essence).toBeCloseTo(4);
	});

	it('builds a legal karma mage', () => {
		const start = newCharacter({ buildMethod: 'Karma', metatype: human });
		const r = run(start, [
			{ type: 'setMetatype', name: 'Elf' },
			{ type: 'addItem', kind: 'quality', name: 'Magician' },
			{ type: 'setAttribute', abbrev: 'MAG', karma: 4 },
			{ type: 'setAttribute', abbrev: 'WIL', karma: 3 },
			{ type: 'setAttribute', abbrev: 'LOG', karma: 3 },
			{ type: 'setSkill', name: 'Spellcasting', karma: 5 },
			{ type: 'setSkill', name: 'Summoning', karma: 4 },
			{ type: 'setTradition', name: 'Hermetic' },
			{ type: 'addItem', kind: 'spell', name: 'Manabolt' },
			{ type: 'addItem', kind: 'spell', name: 'Heal' },
			{ type: 'addItem', kind: 'lifestyle', name: 'Low' },
			{ type: 'setNuyenKarma', karma: 2 }
		]);
		expect(r.doc.magician && r.doc.magEnabled).toBe(true);
		expect(r.hard).toEqual([]);
		expect(r.build.problems).toEqual([]);
		expect(r.sheet.magic?.drainPool).toBeGreaterThan(0);
		expect(r.build.karmaSpent.map((s) => s.label)).toEqual(
			expect.arrayContaining(['Metatype', 'Attributes', 'Active skills', 'Spells'])
		);
	});

	it('reports illegal builds and rejects bad commands', () => {
		const start = newCharacter({ buildMethod: 'Priority', metatype: human });
		const r = run(start, [
			{ type: 'setPriority', category: 'attributes', value: 'A' },
			{ type: 'setPriority', category: 'skills', value: 'A' },
			{ type: 'setPriority', category: 'metatype', value: 'B' },
			{ type: 'setPriority', category: 'special', value: 'C' },
			{ type: 'setPriority', category: 'resources', value: 'D' },
			{ type: 'setAttribute', abbrev: 'AGI', base: 9 },
			{ type: 'setAttribute', abbrev: 'BOD', base: 5 },
			{ type: 'setAttribute', abbrev: 'STR', base: 5 }
		]);
		expect(r.hard.join(' ')).toContain('AGI');
		expect(r.build.problems.join(' ')).toContain('only once');
		expect(() => run(start, [{ type: 'addItem', kind: 'gear', name: 'No Such Thing' }])).toThrow(
			CommandError
		);
		expect(() => run(start, [{ type: 'setAttribute', abbrev: 'AGI', base: -1 }])).toThrow(
			CommandError
		);
		expect(() => run(start, [{ type: 'setSkill', name: 'Basket Weaving', base: 1 }])).toThrow(
			CommandError
		);
		expect(() =>
			run(newCharacter({ buildMethod: 'Karma', metatype: human }), [
				{ type: 'setPriority', category: 'skills', value: 'A' }
			])
		).toThrow(CommandError);
	});
});

describe.skipIf(!haveCharacters)('every command', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `c-${++n}` };
	const human = { name: 'Human', category: 'Metahuman' };

	it('has a contact of the campaign once', () => {
		const start = newCharacter({ buildMethod: 'Karma', metatype: human });
		const add: Command = { type: 'addContact', name: 'Fixer', campaignContact: 'shared-1' };
		const run = (d: Character, cmds: Command[]) => applyCommands(d, cmds, ctx);
		const doc = run(start, [add, { type: 'addContact', name: 'Fence' }]);
		expect(doc.contacts[0]).toMatchObject({ name: 'Fixer', campaignContact: 'shared-1' });
		const fence = { type: 'updateContact', id: doc.contacts[1]!.id } as const;
		expect(() => run(doc, [add])).toThrow(CommandError);
		expect(() => run(doc, [{ ...fence, campaignContact: 'shared-1' }])).toThrow(CommandError);
		expect(() => run(doc, [{ ...fence, campaignContact: 'not an id' }])).toThrow(CommandError);
		const both = run(doc, [{ ...fence, campaignContact: 'shared-2' }]);
		expect(both.contacts[1]!.campaignContact).toBe('shared-2');
	});

	it('edits identity, talents, groups, knowledge, items and contacts', () => {
		let d = newCharacter({ buildMethod: 'SumtoTen', metatype: human });
		d = applyCommands(
			d,
			[
				{ type: 'setIdentity', field: 'concept', value: 'Face' },
				{ type: 'setMetatype', name: 'Elf', metavariant: 'Nocturna' },
				{ type: 'setPriority', category: 'special', value: 'B' },
				{ type: 'setTalent', talent: 'Adept', skills: ['Blades'] },
				{ type: 'setSkillGroup', name: 'Athletics', base: 2 },
				{ type: 'setSkill', name: 'Blades', base: 3 },
				{ type: 'addSpecialization', skill: 'Blades', name: 'Knives' },
				{ type: 'addKnowledgeSkill', name: 'Sperethiel', kind: 'Language' },
				{ type: 'addItem', kind: 'power', name: 'Improved Reflexes', rating: 2 },
				{ type: 'addItem', kind: 'gear', name: 'Meta Link' },
				{ type: 'addItem', kind: 'bioware', name: 'Muscle Toner', rating: 2, grade: 'Used' },
				{ type: 'addItem', kind: 'quality', name: 'Mentor Spirit' },
				{ type: 'addItem', kind: 'mentorSpirit', name: 'Dragonslayer' },
				{ type: 'addItem', kind: 'martialArt', name: 'Krav Maga' },
				{ type: 'addContact', name: 'Fence' },
				{ type: 'setNuyenKarma', karma: 5 }
			],
			ctx
		);
		expect(d.identity.concept).toBe('Face');
		expect(d.metatype).toMatchObject({ name: 'Elf', metavariant: { name: 'Nocturna' } });
		expect(d.adept && d.magEnabled && !d.magician).toBe(true);
		expect(d.priorities?.talentSkills).toEqual(['Blades']);
		expect(d.skillGroups[0]).toMatchObject({ name: 'Athletics', base: 2 });
		expect(d.skills[0]!.specializations[0]!.name).toBe('Knives');
		expect(d.powers[0]!.rating).toBe(2);
		expect(d.cyberware[0]).toMatchObject({ kind: 'Bioware', grade: 'Used', rating: 2 });
		expect(d.nuyenBP).toBe(5);

		const know = d.knowledgeSkills[0]!;
		const gear = d.gear[0]!;
		const contact = d.contacts[0]!;
		d = applyCommands(
			d,
			[
				{ type: 'setKnowledgeSkill', id: know.id, base: 3, karma: 1 },
				{ type: 'addSpecialization', skill: know.id, name: 'Reading' },
				{ type: 'removeSpecialization', skill: 'Blades', name: 'Knives' },
				{ type: 'addItem', kind: 'gear', name: 'Medkit', rating: 2, parentId: gear.id },
				{ type: 'updateItem', kind: 'gear', id: gear.id, qty: 2, equipped: false, location: 'Car' },
				{
					type: 'updateContact',
					id: contact.id,
					loyalty: 3,
					role: 'Fence',
					location: 'Redmond',
					notes: 'Owes me one.',
					linkedCharacter: 'c-2'
				},
				{ type: 'setSkillGroup', name: 'Athletics', base: 0 },
				{ type: 'setSkill', name: 'Blades', base: 0 }
			],
			ctx
		);
		expect(d.knowledgeSkills[0]).toMatchObject({ base: 3, karma: 1 });
		expect(d.gear[0]).toMatchObject({ qty: 2, equipped: false, location: 'Car' });
		expect(d.gear[0]!.children[0]!.name).toBe('Medkit');
		expect(d.contacts[0]).toMatchObject({
			loyalty: 3,
			role: 'Fence',
			notes: 'Owes me one.',
			linkedCharacter: 'c-2'
		});
		expect(d.skillGroups).toEqual([]);
		expect(d.skills).toEqual([]);

		d = applyCommands(
			d,
			[
				{ type: 'removeItem', kind: 'gear', id: d.gear[0]!.children[0]!.id },
				{ type: 'removeItem', kind: 'power', id: d.powers[0]!.id },
				{ type: 'removeKnowledgeSkill', id: know.id },
				{ type: 'removeContact', id: contact.id },
				{ type: 'setTalent', talent: '' }
			],
			ctx
		);
		expect(d.gear[0]!.children).toEqual([]);
		expect(d.powers).toEqual([]);
		expect(d.knowledgeSkills).toEqual([]);
		expect(d.contacts).toEqual([]);
		expect(d.magEnabled).toBe(false);
	});

	it('refuses commands that do not fit', () => {
		const d = newCharacter({ buildMethod: 'Priority', metatype: human });
		const bad: Command[] = [
			{ type: 'setMetatype', name: 'Gnome Wizard' },
			{ type: 'setMetatype', name: 'Elf', metavariant: 'Nope' },
			{ type: 'setPriority', category: 'skills', value: 'Z' },
			{ type: 'setTalent', talent: 'Wizard' },
			{ type: 'setSkillGroup', name: 'Juggling', base: 1 },
			{ type: 'addSpecialization', skill: 'Pistols', name: 'Revolvers' },
			{ type: 'addKnowledgeSkill', name: 'X', kind: 'Hobby' },
			{ type: 'addKnowledgeSkill', name: ' ', kind: 'Street' },
			{ type: 'setKnowledgeSkill', id: 'nope', base: 1 },
			{ type: 'updateItem', kind: 'gear', id: 'nope', qty: 1 },
			{ type: 'removeItem', kind: 'gear', id: 'nope' },
			{ type: 'setTradition', name: 'Nope' },
			{ type: 'bondStackedFocus', id: 'nope' },
			{ type: 'removeSpecialization', skill: 'Pistols', name: 'Revolvers' },
			{ type: 'updateContact', id: 'nope' },
			{ type: 'updateContact', id: 'c1', notes: 'x'.repeat(20_001) },
			{ type: 'updateContact', id: 'c1', linkedCharacter: 'x'.repeat(65) },
			{ type: 'addItem', kind: 'cyberware', name: 'Wired Reflexes', rating: 9 },
			{ type: 'addItem', kind: 'cyberware', name: 'Wired Reflexes', rating: 1, grade: 'Gold' },
			{ type: 'addItem', kind: 'gear', name: 'Medkit', parentId: 'nope' },
			{ type: 'setIdentity', field: 'name', value: 'x'.repeat(30_000) },
			{ type: 'setNuyenKarma', karma: 1.5 },
			{ type: 'unknown' } as unknown as Command
		];
		for (const cmd of bad)
			expect(() => applyCommands(d, [cmd], ctx), cmd.type).toThrow(CommandError);
	});
});
