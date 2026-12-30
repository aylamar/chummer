// SPDX-License-Identifier: GPL-3.0-or-later
// What the pickers offer a character, checked against Chummer's own data.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compileRuleset, RulesIndex } from '@chummer/data';
import { applyCommands, newCharacter, type Command } from '@chummer/engine';
import { describe, expect, it } from 'vitest';
import { listRecordPage, listRecords, type PickerKind } from './records.ts';

const dir = resolve(import.meta.dirname, '../../../../../.fixtures/data');

// Skipped without the fixtures (pnpm fixtures).
describe.skipIf(!existsSync(dir))('listRecords', () => {
	const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.xml')) : [];
	const base = Object.fromEntries(files.map((f) => [f, readFileSync(join(dir, f), 'utf8')]));
	const rules = new RulesIndex(compileRuleset({ base }).bundle);
	let n = 0;
	const make = (...commands: Command[]) =>
		applyCommands(
			newCharacter({ buildMethod: 'Karma', metatype: { name: 'Human', category: 'Metahuman' } }),
			commands,
			{ rules, newId: () => `r-${++n}` }
		);
	const add = (kind: PickerKind, name: string) =>
		({ type: 'addItem', kind, name }) as unknown as Command;
	const names = (kind: PickerKind, opts: Parameters<typeof listRecordPage>[2]) =>
		listRecords(rules, kind, { limit: 10_000, ...opts }).map((r) => r.name);

	it('puts names that start with the search before those that only hold it', () => {
		const found = names('weapon', { q: 'ares' });
		const starts = found.map((name) => name.toLowerCase().startsWith('ares'));
		expect(starts[0]).toBe(true);
		expect(starts.lastIndexOf(true)).toBeLessThan(starts.indexOf(false));
	});

	it('offers a weapon only accessories that fit it', () => {
		const doc = make(add('weapon', 'Ares Predator V'), add('weapon', 'Katana'));
		const fits = (i: number) => names('accessory', { doc, parentId: doc.weapons[i].id });
		expect(fits(0)).toContain('Silencer/Suppressor');
		expect(fits(1)).not.toContain('Silencer/Suppressor');
		expect(names('accessory', { doc })).toContain('Silencer/Suppressor');
	});

	it('finds the underbarrel weapon an accessory is for', () => {
		const doc = make(add('weapon', 'AK-98'));
		const [launcher] = doc.weapons[0].underbarrel;
		const all = names('accessory', { doc }).length;
		expect(names('accessory', { doc, parentId: launcher.id }).length).toBeLessThan(all);
	});

	it('offers the techniques of a martial art that are not known yet', () => {
		const doc = make(add('martialArt', 'Aikido'));
		const [art] = doc.martialArts;
		const offered = names('technique', { doc, parentId: art.id });
		expect(offered.length).toBeGreaterThan(1);
		expect(offered.length).toBeLessThan(names('technique', { doc }).length);
		const known = {
			...doc,
			martialArts: [{ ...art, techniques: [{ id: 't', name: offered[0] }] }]
		};
		expect(names('technique', { doc: known as typeof doc, parentId: art.id })).toEqual(
			offered.slice(1)
		);
	});

	it('says what learning costs in play, and only then', () => {
		const doc = make(add('martialArt', 'Aikido'), {
			type: 'setSkill',
			name: 'Archery',
			karma: 12
		});
		const row = (d: typeof doc, kind: PickerKind, q: string, parentId?: string) =>
			listRecords(rules, kind, { doc: d, q, parentId })[0];
		expect(row(doc, 'quality', 'Ambidextrous')).toMatchObject({ karma: '4', cost: undefined });
		const played = { ...doc, created: true };
		// Twice its karma, as CharacterCareer.AddQuality charges.
		expect(row(played, 'quality', 'Ambidextrous').cost).toBe(8);
		expect(row(played, 'quality', 'Bad Luck').cost).toBe(0);
		expect(row(played, 'skill', 'Blades').cost).toBe(2);
		expect(row(played, 'technique', 'Counterstrike', doc.martialArts[0].id).cost).toBe(0);
		// What is not learned for karma has no such cost.
		expect(row(played, 'weapon', 'Katana').cost).toBeUndefined();
		// A skill that can go no higher cannot be picked.
		expect(row(played, 'skill', 'Archery')).toMatchObject({
			cost: undefined,
			unmet: ['already at its maximum']
		});
	});

	it('offers metamagics for the kind of magic the character has', () => {
		const offered = (quality: string) => names('metamagic', { doc: make(add('quality', quality)) });
		expect(offered('Magician')).toContain('Quickening');
		expect(offered('Adept')).not.toContain('Quickening');
	});

	it('offers only the metamagic that a tradition sets for the grade', () => {
		const doc = make(
			add('quality', 'Magician'),
			{ type: 'setTradition', name: 'Islam [Islamic Alchemist]' },
			{ type: 'addInitiationGrade' }
		);
		const parentId = doc.initiationGrades[0].id;
		expect(names('metamagic', { doc }).length).toBeGreaterThan(1);
		expect(names('metamagic', { doc, parentId })).toEqual(['Fixation']);
	});

	it('leaves out the spells that a talent cannot learn', () => {
		const spells = (quality: string) =>
			listRecords(rules, 'spell', { doc: make(add('quality', quality)), limit: 10_000 });
		const kinds = (quality: string) => new Set(spells(quality).map((r) => r.category));
		expect(kinds('Magician').size).toBeGreaterThan(5);
		expect([...kinds('Adept')]).toEqual(['Rituals']);
	});

	it('offers a standard lifestyle core qualities, an advanced one any', () => {
		const doc = make(add('lifestyle', 'Low'));
		const { id } = doc.lifestyles[0];
		const sources = (d: typeof doc) =>
			listRecords(rules, 'lifestyleQuality', { doc: d, parentId: id, limit: 10_000 })
				.filter((r) => r.category !== 'Contracts')
				.map((r) => r.source);
		expect(new Set(sources(doc))).toEqual(new Set(['SR5']));
		const advanced = { ...doc, lifestyles: [{ ...doc.lifestyles[0], styleType: 'Advanced' }] };
		expect(new Set(sources(advanced as typeof doc)).size).toBeGreaterThan(1);
	});

	it('keeps mentors and paragons apart', () => {
		expect(names('mentorSpirit', {})).toContain('Bear');
		const paragons = names('mentorSpirit', { category: 'Paragon' });
		expect(paragons.length).toBeGreaterThan(0);
		expect(paragons).not.toContain('Bear');
	});

	it('leaves out records of books that are not enabled', () => {
		const core = new RulesIndex({ ...rules.bundle, enabledBooks: ['SR5'] });
		const page = listRecordPage(core, 'weapon', { limit: 10_000 });
		expect(new Set(page.records.map((r) => r.source))).toEqual(new Set(['SR5']));
		expect(page.total).toBeLessThan(names('weapon', {}).length);
	});

	it('searches life modules by module and name', () => {
		const page = listRecordPage(rules, 'lifeModule', { q: 'ucas', category: 'Nationality' });
		expect(page.total).toBeGreaterThan(0);
		expect(page.records[0]).toMatchObject({ karma: expect.stringMatching(/^\d+$/) as unknown });
	});
});
