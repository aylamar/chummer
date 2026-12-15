// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { checkBuild } from './build.ts';
import { newCharacter, type Character } from './character.ts';
import { collectImprovements } from './collect.ts';
import { applyCommands, CommandError, type Command } from './commands.ts';
import {
	lifeModuleChoices,
	lifeModuleNode,
	lifeModulePrompts,
	lifeModuleStages
} from './lifemodules.ts';
import { buildSheet } from './sheet.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe.skipIf(!haveCharacters)('life modules', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `lm-${++n}` };
	const run = (doc: Character, cmds: Command[]) => {
		const next = applyCommands(doc, cmds, ctx);
		const { improvements, warnings } = collectImprovements(next, rules);
		const sheet = buildSheet(next, { rules, improvements });
		return { doc: next, sheet, warnings, build: checkBuild(next, { rules, improvements, sheet }) };
	};
	const byName = (name: string) => lifeModuleChoices(rules).find((c) => c.name === name)!;

	it('lists stages in order and modules or their versions', () => {
		expect(lifeModuleStages(rules)).toEqual([
			'Nationality',
			'Formative Years',
			'Teen Years',
			'Further Education',
			'Real Life'
		]);
		const ucas = byName('General UCAS');
		expect(ucas).toMatchObject({
			module: 'United Canadian American States',
			stage: 'Nationality',
			karma: 15
		});
		const nationality = lifeModuleChoices(rules, 'Nationality');
		expect(nationality.length).toBeGreaterThan(5);
		expect(nationality.every((c) => c.stage === 'Nationality')).toBe(true);
		// Modules without versions are listed themselves.
		expect(lifeModuleChoices(rules).some((c) => !c.module)).toBe(true);
	});

	it('merges a version with its module (GetNodeOverrideable)', () => {
		const node = lifeModuleNode(rules, byName('General UCAS').id)!;
		const fields = (node.c ?? []).map((c) => c.n);
		expect(fields).toContain('karma');
		expect(fields).toContain('stage');
		expect(fields).not.toContain('versions');
		expect(lifeModuleNode(rules, 'United Canadian American States')?.n).toBe('module');
		expect(lifeModuleNode(rules, 'nope')).toBeUndefined();
	});

	it('adds a module as a LifeModule quality that grants levels and costs karma', () => {
		const start = newCharacter({
			buildMethod: 'LifeModule',
			metatype: { name: 'Human', category: 'Metahuman' },
			buildKarma: 750
		});
		const base = run(start, []);
		const ucas = byName('General UCAS');
		const r = run(start, [{ type: 'addLifeModule', id: ucas.id }]);
		const q = r.doc.qualities.find((x) => x.type === 'LifeModule')!;
		expect(q).toMatchObject({ name: 'General UCAS', stage: 'Nationality', origin: 'LifeModule' });

		const log = (s: typeof r.sheet) => s.attributes.find((a) => a.abbrev === 'LOG')!.value;
		expect(log(r.sheet)).toBe(log(base.sheet) + 1);
		expect(r.sheet.skills.find((s) => s.name === 'Etiquette')?.rating).toBe(1);
		// Free knowledge points from the version and its module (2 + 2 + 1 + 1 + 1), plus 2 for LOG.
		expect(r.build.pools.knowledge!.available).toBe(base.build.pools.knowledge!.available + 9);
		const spent = (b: typeof r.build, label: string) =>
			b.karmaSpent.find((x) => x.label === label)?.karma ?? 0;
		expect(spent(r.build, 'Life modules')).toBe(15);
		// The SINner quality comes with the module and is free.
		const sinner = r.doc.qualities.filter((x) => x.addedBy === q.id);
		expect(sinner.every((x) => x.free)).toBe(true);

		// Karma above the free level costs from the free level up: 1 -> 2 is 2 x 2.
		const raised = run(r.doc, [{ type: 'setSkill', name: 'Etiquette', karma: 1 }]);
		expect(raised.sheet.skills.find((s) => s.name === 'Etiquette')?.rating).toBe(2);
		expect(spent(raised.build, 'Active skills')).toBe(4);

		// Removing the module removes what it added.
		const removed = run(r.doc, [{ type: 'removeItem', kind: 'quality', id: q.id }]);
		expect(removed.doc.qualities).toHaveLength(base.doc.qualities.length);
		expect(log(removed.sheet)).toBe(log(base.sheet));
	});

	it('gives skill group levels to every skill in the group', () => {
		const withGroup = lifeModuleChoices(rules).find((c) =>
			JSON.stringify(lifeModuleNode(rules, c.id)).includes('"skillgrouplevel"')
		)!;
		const r = run(
			newCharacter({
				buildMethod: 'LifeModule',
				metatype: { name: 'Human', category: 'Metahuman' }
			}),
			[{ type: 'addLifeModule', id: withGroup.id }]
		);
		const groupImp = collectImprovements(r.doc, rules).improvements.find(
			(i) => i.type === 'SkillGroupLevel'
		);
		expect(groupImp).toBeDefined();
		const inGroup = (rules.bundle.files['skills.xml']?.skills ?? []).filter(
			(s) => s.node.c?.find((c) => c.n === 'skillgroup')?.t === groupImp!.improvedName
		);
		for (const s of inGroup)
			expect(r.sheet.skills.find((x) => x.name === s.name)?.rating).toBeGreaterThan(0);
	});

	it('asks for the choices a module needs and applies each in order', () => {
		const celebrity = byName('Celebrity');
		const node = lifeModuleNode(rules, celebrity.id);
		expect(lifeModulePrompts(node).map((p) => p.label)).toEqual(['Attribute', 'Attribute']);
		expect(lifeModulePrompts(node)[0]!.options).toContain('LOG');
		const rmaf = lifeModuleChoices(rules).find((c) => c.name.startsWith('RMAF Veteran'))!;
		expect(lifeModulePrompts(lifeModuleNode(rules, rmaf.id))).toEqual([
			{ label: 'Skill', options: ['Pilot Ground Craft', 'Pilot Watercraft'] }
		]);

		const start = newCharacter({
			buildMethod: 'LifeModule',
			metatype: { name: 'Human', category: 'Metahuman' }
		});
		for (const choice of [undefined, 'STR', 'STR, ESS', 'STR, BOD, AGI'])
			expect(() =>
				applyCommands(start, [{ type: 'addLifeModule', id: celebrity.id, choice }], ctx)
			).toThrow(/Choose one attribute/);
		const base = run(start, []);
		const r = run(start, [{ type: 'addLifeModule', id: celebrity.id, choice: 'STR, BOD' }]);
		const value = (s: typeof r.sheet, a: string) => s.attributes.find((x) => x.abbrev === a)!.value;
		expect(value(r.sheet, 'STR')).toBe(value(base.sheet, 'STR') + 1);
		expect(value(r.sheet, 'BOD')).toBe(value(base.sheet, 'BOD') + 1);
		expect(r.warnings.filter((w) => w.includes('attributelevel'))).toEqual([]);
	});

	it('refuses modules outside a life module build and unknown modules', () => {
		const ucas = byName('General UCAS');
		const karma = newCharacter({
			buildMethod: 'Karma',
			metatype: { name: 'Human', category: 'Metahuman' }
		});
		expect(() => applyCommands(karma, [{ type: 'addLifeModule', id: ucas.id }], ctx)).toThrow(
			CommandError
		);
		const lm = { ...karma, buildMethod: 'LifeModule' as const };
		expect(() => applyCommands(lm, [{ type: 'addLifeModule', id: 'missing' }], ctx)).toThrow(
			/not in the ruleset/
		);
	});
});

describe.skipIf(!haveCharacters)('less common edit commands', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `c-${++n}` };
	const human = { name: 'Human', category: 'Metahuman' };

	it('adds a module with qualities and a choice; removing it removes them', () => {
		const lm = newCharacter({ buildMethod: 'LifeModule', metatype: human });
		const farm = lifeModuleChoices(rules).find((c) => c.name === 'Farm Living')!;
		expect(() =>
			applyCommands(lm, [{ type: 'addLifeModule', id: farm.id, choice: 'Corn' }], ctx)
		).toThrow(/nothing to choose/);
		const doc = applyCommands(lm, [{ type: 'addLifeModule', id: farm.id }], ctx);
		const module = doc.qualities.find((q) => q.type === 'LifeModule')!;
		expect(module.extra).toBeUndefined();
		const added = doc.qualities.filter((q) => q.addedBy === module.id).map((q) => q.name);
		expect(added).toEqual(['Uneducated', 'Toughness']);
		const after = applyCommands(doc, [{ type: 'removeItem', kind: 'quality', id: module.id }], ctx);
		expect(after.qualities).toEqual([]);
	});

	it('sets metavariants, groups, gear details, nested ware and contacts', () => {
		const start = newCharacter({ buildMethod: 'Karma', metatype: human });
		const doc = applyCommands(
			start,
			[
				{ type: 'setMetatype', name: 'Elf', metavariant: 'Dryad' },
				{ type: 'setSkillGroup', name: 'Firearms', karma: 2 },
				{ type: 'addKnowledgeSkill', name: 'Seattle', kind: 'Street' },
				{ type: 'addSpecialization', skill: 'Seattle', name: 'Redmond' },
				{ type: 'addItem', kind: 'metamagic', name: 'Improved Astral Form' },
				{ type: 'addItem', kind: 'vehicle', name: 'Dodge Scoot (Scooter)' },
				{ type: 'addItem', kind: 'gear', name: 'Fake SIN', rating: 3, qty: 2, extra: 'Jane Roe' },
				{ type: 'addItem', kind: 'cyberware', name: 'Obvious Full Arm', extra: 'Left' },
				{ type: 'addContact', name: 'Fixer' }
			],
			ctx
		);
		expect(doc.metatype.metavariant?.name).toBe('Dryad');
		expect(doc.skillGroups[0]).toMatchObject({ name: 'Firearms', karma: 2 });
		expect(doc.knowledgeSkills[0]!.specializations[0]!.name).toBe('Redmond');
		expect(doc.metamagics[0]!.name).toBe('Improved Astral Form');
		expect(doc.vehicles[0]!.name).toBe('Dodge Scoot (Scooter)');
		expect(doc.gear[0]).toMatchObject({ rating: 3, qty: 2 });
		const arm = doc.cyberware[0]!;
		expect(arm.location).toBe('Left');

		const gear = doc.gear[0]!;
		const next = applyCommands(
			doc,
			[
				{ type: 'addItem', kind: 'cyberware', name: 'Cyberarm Gyromount', parentId: arm.id },
				{
					type: 'updateItem',
					kind: 'gear',
					id: gear.id,
					qty: 5,
					equipped: false,
					wirelessOn: true,
					location: 'Safehouse',
					notes: 'spare'
				},
				{
					type: 'updateContact',
					id: doc.contacts[0]!.id,
					name: 'Dodger',
					role: 'Decker',
					location: 'Seattle',
					connection: 4,
					loyalty: 3
				}
			],
			ctx
		);
		expect(next.cyberware[0]!.children[0]!.name).toBe('Cyberarm Gyromount');
		expect(next.gear[0]).toMatchObject({ qty: 5, equipped: false, location: 'Safehouse' });
		expect(next.contacts[0]).toMatchObject({ name: 'Dodger', connection: 4, loyalty: 3 });
	});

	it('refuses bad input', () => {
		const start = newCharacter({ buildMethod: 'Karma', metatype: human });
		const bad: Command[] = [
			{ type: 'setIdentity', field: 'nope' as 'name', value: 'x' },
			{ type: 'setAttribute', abbrev: 'XYZ' as 'BOD', base: 1 },
			{ type: 'addItem', kind: 'nope' as 'gear', name: 'x' },
			{ type: 'addItem', kind: 'cyberware', name: 'Cyberarm Gyromount', parentId: 'missing' },
			{ type: 'updateContact', id: 'missing', name: 'x' }
		];
		for (const cmd of bad) expect(() => applyCommands(start, [cmd], ctx)).toThrow(CommandError);
	});
});
