// SPDX-License-Identifier: GPL-3.0-or-later
import { compileRuleset, RulesIndex } from '@chummer/data';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { newCharacter, type Character } from './character.ts';
import { collectImprovements } from './collect.ts';
import { applyCommands, type Command } from './commands.ts';
import { buildSheet } from './sheet.ts';
import {
	optionalPowerCount,
	spiritForm,
	spiritOptions,
	spiritStats,
	spiritType,
	traditionSpirits
} from './spirits.ts';
import { DATA_DIR, dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe.skipIf(!haveCharacters)('spirits', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `s-${++n}` };
	const make = (quality: string, more: Command[] = []): Character =>
		applyCommands(
			newCharacter({ buildMethod: 'Karma', metatype: { name: 'Human', category: 'Metahuman' } }),
			[{ type: 'addItem', kind: 'quality', name: quality }, ...more],
			ctx
		);
	const mage = (tradition: string, more: Command[] = []) =>
		make('Magician', [{ type: 'setTradition', name: tradition }, ...more]);
	const callable = (doc: Character) =>
		Object.fromEntries(
			traditionSpirits(doc, rules, collectImprovements(doc, rules).improvements).map((s) => [
				s.name,
				s.categories.join()
			])
		);
	const stats = (kind: 'Spirit' | 'Sprite', name: string, force: number) =>
		spiritStats(spiritType(rules, kind, name)!, force);
	const attributes = (s: ReturnType<typeof stats>) =>
		Object.fromEntries(s.attributes.map((a) => [a.name, a.value]));
	const pools = (s: ReturnType<typeof stats>) =>
		Object.fromEntries(s.skills.map((x) => [x.name, x.pool]));

	it('gives the same spirit another category in another tradition', () => {
		expect(callable(mage('Hermetic'))).toEqual({
			'Spirit of Fire': 'combat',
			'Spirit of Air': 'detection',
			'Spirit of Man': 'health',
			'Spirit of Water': 'illusion',
			'Spirit of Earth': 'manipulation'
		});
		expect(callable(mage('Islam'))['Spirit of Fire']).toBe('manipulation');
		expect(callable(mage('Shamanic'))['Spirit of Earth']).toBe('health');
	});

	it('offers a tradition without spirits of its own the ones it is limited to (Toxic)', () => {
		const doc = mage('Hermetic');
		doc.tradition = {
			sourceId: rules.find('tradition', '', 'Toxic')!.id.toLowerCase(),
			name: 'Toxic',
			spirits: {},
			stream: false
		};
		expect(Object.keys(callable(doc))).toContain('Noxious');
		expect(callable(doc)['Noxious']).toBe('');
	});

	it('lets a custom tradition pick a spirit for each category', () => {
		let doc = mage('Custom');
		expect(callable(doc)).toEqual({});
		expect(spiritOptions(doc, rules).custom).toContain('Plant Spirit');
		const set = (category: string, name: string) =>
			applyCommands(doc, [{ type: 'setTraditionSpirit', category, name } as Command], ctx);
		doc = set('combat', 'Spirit of Fire');
		doc = set('health', 'Spirit of Fire');
		doc = set('illusion', 'Plant Spirit');
		expect(callable(doc)).toEqual({
			'Spirit of Fire': 'combat,health',
			'Plant Spirit': 'illusion'
		});
		doc = set('illusion', '');
		expect(Object.keys(callable(doc))).toEqual(['Spirit of Fire']);
		expect(() => set('combat', 'Nobody')).toThrow('Unknown spirit Nobody.');
		expect(() => set('rituals', 'Plant Spirit')).toThrow('Unknown spell category.');
		doc = mage('Hermetic');
		expect(() => set('combat', 'Plant Spirit')).toThrow('Only a custom tradition');
	});

	it('works out a spirit of fire at Force 4', () => {
		const type = spiritType(rules, 'Spirit', 'Spirit of Fire')!;
		expect(type).toMatchObject({ source: 'SR5', weaknesses: ['Allergy (Water, Severe)'] });
		expect(type.powers).toContain('Energy Aura');
		expect(type.optionalPowers).toEqual(['Fear', 'Guard', 'Noxious Breath', 'Search']);
		const s = spiritStats(type, 4);
		expect(attributes(s)).toEqual({
			...{ BOD: 5, AGI: 6, REA: 7, STR: 2, WIL: 4, LOG: 4, INT: 5, CHA: 4 },
			...{ EDG: 2, ESS: 4, MAG: 4 }
		});
		expect(pools(s)).toEqual({
			Assensing: 9,
			'Astral Combat': 8,
			'Exotic Ranged Weapon': 10,
			Flight: 10,
			Perception: 9,
			'Unarmed Combat': 10
		});
		expect(s).toMatchObject({
			initiative: { value: 11, dice: 2 },
			astralInitiative: { value: 8, dice: 3 },
			limits: [
				{ name: 'Physical', value: 6 },
				{ name: 'Mental', value: 6 },
				{ name: 'Social', value: 6 },
				{ name: 'Astral', value: 6 }
			],
			monitors: [
				{ name: 'Physical', boxes: 11 },
				{ name: 'Stun', boxes: 10 }
			],
			defense: 12,
			resist: 5,
			hardenedArmor: 8,
			optionalCount: 1
		});
		const limit = (name: string) => s.skills.find((x) => x.name === name)?.limit;
		expect(limit('Perception')).toEqual({ name: 'Mental', value: 6 });
		expect(limit('Assensing')).toEqual({ name: 'Astral', value: 6 });
		// That one depends on the weapon.
		expect(limit('Exotic Ranged Weapon')).toBeUndefined();
		// STR F-2 at Force 1 is still 1, and an optional power comes with every 3 points of Force.
		expect(attributes(spiritStats(type, 1)).STR).toBe(1);
		expect([2, 3, 6].map((f) => optionalPowerCount(type, f))).toEqual([0, 1, 2]);
	});

	it('rolls skills of Magic with the Force, and halves a watcher', () => {
		expect(
			stats('Spirit', 'Spirit of Man', 5).skills.find((s) => s.name === 'Spellcasting')
		).toMatchObject({ attribute: 'MAG', pool: 10, limit: { name: 'Force', value: 5 } });
		const watcher = stats('Spirit', 'Watcher', 6);
		// No body: nothing to hit or hurt on the physical plane.
		expect(attributes(watcher)).not.toHaveProperty('BOD');
		expect(watcher.monitors.map((m) => m.name)).toEqual(['Stun']);
		expect(watcher.defense).toBeUndefined();
		expect(watcher.initiative).toBeUndefined();
		expect(watcher.astralInitiative).toEqual({ value: 12, dice: 2 });
		expect(watcher.limits.map((l) => l.name)).toEqual(['Mental', 'Social', 'Astral']);
		expect(pools(watcher).Perception).toBe(3 + 4);
		expect(watcher.optionalCount).toBe(0);
		// F/2 rounds up.
		expect(stats('Spirit', 'Fire Elemental', 4).astralInitiative).toEqual({ value: 6, dice: 3 });
		expect(attributes(stats('Spirit', 'Fire Elemental', 5)).CHA).toBe(3);
	});

	it('works out a toxic spirit, which has no critter record', () => {
		const s = stats('Spirit', 'Noxious', 6);
		expect(s).toMatchObject({ initiative: { value: 16, dice: 2 }, optionalCount: 2 });
		expect(attributes(s).EDG).toBe(3);
	});

	it('gives every spirit with a list an optional power for each 3 points of Force', () => {
		const types = rules.bundle.files['traditions.xml']!.spirits!.map((r) =>
			spiritType(rules, 'Spirit', r.name)!
		);
		const listed = types.filter((t) => t.optionalPowers.length);
		expect(listed.length).toBeGreaterThan(40);
		for (const t of listed)
			expect(
				[2, 5, 6].map((f) => optionalPowerCount(t, f)),
				t.name
			).toEqual([0, 1, 2]);
	});

	it('gives a sprite Matrix attributes', () => {
		const s = stats('Sprite', 'Courier Sprite', 4);
		expect(s.attributes).toEqual([
			{ name: 'Attack', value: 4 },
			{ name: 'Sleaze', value: 7 },
			{ name: 'Data Processing', value: 5 },
			{ name: 'Firewall', value: 6 },
			{ name: 'Resonance', value: 4 }
		]);
		expect(s).toMatchObject({
			initiative: { value: 9, dice: 4 },
			limits: [],
			monitors: [{ name: 'Matrix', boxes: 10 }],
			optionalCount: 0
		});
		expect(s.skills[0]).toEqual({
			name: 'Computer',
			attribute: '',
			pool: 8,
			parts: [
				{ label: 'Rating', value: 4 },
				{ label: 'Level', value: 4 }
			]
		});
		expect(s).not.toHaveProperty('astralInitiative');
		expect(s).not.toHaveProperty('hardenedArmor');
		// The generalist picks 2 of the powers at any Level.
		expect(stats('Sprite', 'Generalist Sprite', 1).optionalCount).toBe(2);
	});

	it('reads the optional powers a data pack gives sprites', () => {
		const pack = join(DATA_DIR, '../customdata/Kill Code Sprite Optional Powers');
		expect(existsSync(pack)).toBe(true);
		const xml = (dir: string) =>
			Object.fromEntries(
				readdirSync(dir)
					.filter((f) => f.endsWith('.xml') && f !== 'manifest.xml')
					.map((f) => [f, readFileSync(join(dir, f), 'utf8')])
			);
		const packed = new RulesIndex(
			compileRuleset({ base: xml(DATA_DIR), packs: [{ name: 'Kill Code', files: xml(pack) }] })
				.bundle
		);
		const type = spiritType(packed, 'Sprite', 'Crack Sprite')!;
		expect(type.optionalPowers).toContain('Borrowed IP');
		expect([2, 4, 6].map((f) => optionalPowerCount(type, f))).toEqual([0, 1, 2]);
	});

	it('knows every spirit and sprite in the rules', () => {
		const names = (file: string) => rules.bundle.files[file]!.spirits!.map((r) => r.name);
		for (const [kind, file] of [
			['Spirit', 'traditions.xml'],
			['Sprite', 'streams.xml']
		] as const)
			for (const name of names(file)) {
				const s = stats(kind, name, 6);
				for (const v of [...s.attributes.map((a) => a.value), ...s.skills.map((x) => x.pool)])
					expect(v, name).toBeGreaterThan(0);
			}
		expect(spiritType(rules, 'Spirit', 'Spirit of Guidance')).toBeUndefined();
	});

	it('puts the stats on the sheet, with the possession of the tradition', () => {
		const doc = mage('Qabbalism', [
			{ type: 'addSpirit', name: 'Spirit of Fire', force: 3, services: 1 }
		]);
		expect(spiritForm(doc, rules)).toBe('Possession');
		const improvements = collectImprovements(doc, rules).improvements;
		const magic = buildSheet(doc, { rules, improvements }).magic!;
		expect(magic.spirits[0]).toMatchObject({ type: 'Spirit of Fire', optionalPowers: [] });
		expect(magic.callable).toContainEqual({ name: 'Spirit of Fire', categories: ['health'] });
		expect(magic.spiritTypes).toHaveLength(5);
		const fire = magic.spiritTypes.find((t) => t.name === 'Spirit of Fire')!;
		expect(fire.powers).toContain('Possession');
		expect(fire.powers).not.toContain('Materialization');
		expect(spiritStats(fire, 3).hardenedArmor).toBeUndefined();
	});

	it('picks optional powers up to what the Force allows', () => {
		let doc = mage('Hermetic', [
			{ type: 'addSpirit', name: 'Spirit of Fire', force: 6, services: 1 }
		]);
		const id = doc.spirits[0]!.id;
		const pick = (optionalPowers: string[], force?: number) =>
			applyCommands(doc, [{ type: 'updateSpirit', id, optionalPowers, force }], ctx);
		doc = pick(['Fear', 'Guard', 'Fear']);
		expect(doc.spirits[0]!.optionalPowers).toEqual(['Fear', 'Guard']);
		expect(() => pick(['Venom'])).toThrow("Spirit of Fire can't have that power.");
		expect(() => pick(['Fear', 'Guard', 'Search'])).toThrow('gets 2 optional powers');
		// Lowering the Force keeps the picks; they come off one at a time.
		doc = applyCommands(doc, [{ type: 'updateSpirit', id, force: 2 }], ctx);
		expect(() => pick(['Fear', 'Search'])).toThrow('gets 0 optional powers');
		doc = pick(['Fear']);
		doc = pick([]);
		expect(doc.spirits[0]!.optionalPowers).toBeUndefined();
	});
});
