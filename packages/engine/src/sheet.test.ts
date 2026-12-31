// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { newCharacter, type CharacterInput } from './character.ts';
import { collectImprovements } from './collect.ts';
import { improvement, type Improvement } from './improvement.ts';
import type { ImprovementType } from './improvement-types.ts';
import {
	buildSheet,
	fillAttributes,
	drainAt,
	spellDv,
	spellName,
	spellImprovements,
	weaponAccuracy,
	weaponSkillName
} from './sheet.ts';
import { itemPrompt } from './prompts.ts';
import { spiritOptions } from './spirits.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

const imp = (type: ImprovementType, value: number, f: Partial<Improvement> = {}): Improvement =>
	improvement({ type, source: 'Quality', sourceName: 'q', value, ...f });

describe('weaponSkillName', () => {
	it('maps categories to skills', () => {
		expect(weaponSkillName('Heavy Pistols')).toBe('Pistols');
		expect(weaponSkillName('Assault Rifles')).toBe('Automatics');
		expect(weaponSkillName('Crossbows')).toBe('Archery');
		expect(weaponSkillName('Blades')).toBe('Blades');
		expect(weaponSkillName('Improvised Weapons')).toBe('Clubs');
		expect(weaponSkillName('Exotic Melee Weapons', 'Whip')).toBe('Exotic Melee Weapon (Whip)');
		expect(weaponSkillName('Special Weapons', 'Net')).toBe('Exotic Ranged Weapon (Net)');
		expect(weaponSkillName('Flamethrowers')).toContain('Flamethrowers');
		expect(weaponSkillName('Laser Weapons')).toContain('Laser');
		expect(weaponSkillName('Light Machine Guns')).toBe('Heavy Weapons');
		expect(weaponSkillName('Shotguns')).toBe('Longarms');
		expect(weaponSkillName('Throwing Weapons')).toBe('Throwing Weapons');
		expect(weaponSkillName('Unarmed')).toBe('Unarmed Combat');
	});
});

describe('fillAttributes', () => {
	it('fills attributes and evaluates bracketed sums', () => {
		expect(fillAttributes('({STR}+2)P', () => 4)).toBe('6P');
		expect(fillAttributes('(Rating*2)S', () => 0, 3)).toBe('6S');
		expect(fillAttributes('8P', () => 0)).toBe('8P');
		expect(fillAttributes('(Chemical)', () => 0)).toBe('(Chemical)');
	});
});

const human = { name: 'Human', category: 'Metahuman' };
// Base points are bought above the metatype minimum (1 for humans).
const attrs = (v: Record<string, number>) =>
	Object.fromEntries(Object.entries(v).map(([k, base]) => [k, { base, karma: 0 }]));

describe.skipIf(!haveCharacters)('buildSheet with the Chummer data', () => {
	const rules = new RulesIndex(dataBundle());
	const sheetOf = (doc: Partial<CharacterInput>, improvements: Improvement[] = []) =>
		buildSheet(newCharacter({ buildMethod: 'Priority', metatype: human, ...doc }), {
			rules,
			improvements
		});

	it('builds a street samurai: augmented attributes, weapons, armor and essence', () => {
		const s = sheetOf(
			{
				identity: { name: 'Razor' } as CharacterInput['identity'],
				attributes: attrs({
					BOD: 5,
					AGI: 5,
					REA: 4,
					STR: 4,
					CHA: 1,
					INT: 3,
					LOG: 2,
					WIL: 3,
					EDG: 2
				}),
				skills: [
					{
						sourceId: '',
						name: 'Pistols',
						base: 5,
						specializations: [{ name: 'Heavy Pistols' }]
					},
					{ sourceId: '', name: 'Blades', base: 3 }
				],
				skillGroups: [{ name: 'Firearms', base: 0 }],
				weapons: [
					{
						id: 'w1',
						sourceId: '',
						name: 'Ares Predator V',
						wirelessOn: true,
						accessories: [
							{ id: 'a1', sourceId: '', name: 'Smartgun System, Internal', wirelessOn: true }
						]
					},
					{ id: 'w2', sourceId: '', name: 'Combat Knife' }
				],
				armor: [{ id: 'ar1', sourceId: '', name: 'Lined Coat' }],
				cyberware: [
					{ id: 'c1', sourceId: '', name: 'Wired Reflexes', rating: 2, grade: 'Alphaware' }
				],
				lifestyles: [{ id: 'l1', sourceId: '', name: 'Crash pad', baseLifestyle: 'Low' }],
				gear: [{ id: 'g1', sourceId: '', name: 'Medkit', rating: 3, children: [] }],
				contacts: [{ id: 'k1', name: 'Fixer', connection: 4, loyalty: 2 }],
				condition: { physical: 3, stun: 0 }
			},
			[imp('Smartlink', 2), imp('Attribute', 0, { improvedName: 'REA', augmented: 2 })]
		);
		expect(s.name).toBe('Razor');
		expect(s.attributes.find((a) => a.abbrev === 'REA')).toMatchObject({
			value: 5,
			totalValue: 7,
			augmented: 2
		});
		expect(s.essence).toBeCloseTo(3.6);
		expect(s.cyberware[0]).toMatchObject({ grade: 'Alphaware', essence: 2.4 });
		expect(s.derived.physicalCM).toBe(11);
		expect(s.derived.woundModifier).toBe(-1);
		expect(s.armor[0]!.rating).toBe(9);
		expect(s.derived.armor).toBe(9);

		const pistols = s.skills.find((x) => x.name === 'Pistols')!;
		expect(pistols).toMatchObject({ attribute: 'AGI', rating: 5, pool: 10, group: 'Firearms' });
		expect(pistols.breakdown.map((b) => b.label)).toEqual(['Rating', 'AGI', 'Wounds']);
		expect(pistols.specializations[0]!.pool).toBe(12);

		const predator = s.weapons.find((w) => w.name === 'Ares Predator V')!;
		expect(predator).toMatchObject({ type: 'Ranged', damage: '8P', skill: 'Pistols' });
		expect(predator.pool).toBe(14);
		expect(predator.breakdown.map((b) => b.label)).toEqual([
			'Pistols',
			'Specialization (Heavy Pistols)',
			'Smartlink'
		]);
		const knife = s.weapons.find((w) => w.name === 'Combat Knife')!;
		expect(knife).toMatchObject({ type: 'Melee', damage: '7P', skill: 'Blades', pool: 8 });
		expect(s.lifestyles[0]).toMatchObject({ baseLifestyle: 'Low', cost: 2000 });
		expect(s.gear[0]).toMatchObject({ name: 'Medkit', rating: 3 });
		expect(s.contacts[0]!.name).toBe('Fixer');
		expect(s.magic).toBeUndefined();
	});

	it('lets a built-in underbarrel weapon use its parent’s smartgun', () => {
		const alpha = (includedInParent: boolean) =>
			sheetOf(
				{
					weapons: [
						{
							id: 'w1',
							sourceId: '',
							name: 'Ares Alpha',
							wirelessOn: true,
							accessories: [
								{
									id: 'a1',
									sourceId: '',
									name: 'Smartgun System, Internal',
									includedInParent: true,
									wirelessOn: true
								}
							],
							underbarrel: [
								{
									id: 'w2',
									sourceId: '',
									name: 'Ares Alpha Grenade Launcher',
									includedInParent,
									wirelessOn: true
								}
							]
						}
					]
				},
				[imp('Smartlink', 2)]
			).weapons.find((w) => w.name === 'Ares Alpha Grenade Launcher')!;
		// Port of Weapon.HasWirelessSmartgun and GetTotalAccuracy.
		expect(alpha(true).accuracy).toBe('6');
		expect(alpha(true).breakdown.map((b) => b.label)).toContain('Smartlink');
		expect(alpha(false).accuracy).toBe('4');
		expect(alpha(false).breakdown.map((b) => b.label)).not.toContain('Smartlink');
	});

	it('builds a magician: talent minimum, drain and spells', () => {
		const s = sheetOf({
			priorities: { special: 'C', talent: 'Magician' },
			magEnabled: true,
			magician: true,
			attributes: attrs({ LOG: 4, WIL: 5 }),
			skills: [{ sourceId: '', name: 'Spellcasting', base: 4 }],
			tradition: { name: 'Hermetic' },
			spells: [{ id: 's1', sourceId: '', name: 'Manabolt' }],
			spirits: [{ id: 'sp1', name: 'Spirit of Air', force: 4, services: 2 }],
			knowledgeSkills: [
				{ id: 'k1', name: 'English', type: 'Language', native: true },
				{ id: 'k2', name: 'Magical Theory', type: 'Academic', base: 3 },
				{ id: 'k3', name: 'Parazoology', type: 'Academic' },
				{ id: 'k4', name: 'Spanish', type: 'Language' }
			]
		});
		const mag = s.specialAttributes.find((a) => a.abbrev === 'MAG')!;
		expect(mag.totalValue).toBe(3);
		expect(s.magic).toMatchObject({
			kind: 'Magician',
			tradition: 'Hermetic',
			drainAttributes: '{WIL} + {LOG}',
			drainPool: 11
		});
		expect(s.magic!.spells[0]).toMatchObject({ type: 'M', range: 'LOS', pool: 7 });
		expect(s.magic!.spirits[0]).toMatchObject({ force: 4, services: 2 });
		expect(s.knowledgeSkills.find((k) => k.native)).toMatchObject({ name: 'English', pool: 0 });
		expect(s.knowledgeSkills.find((k) => k.name === 'Magical Theory')).toMatchObject({
			attribute: 'LOG',
			pool: 8
		});
		// Only languages default (KnowledgeSkill.Type), at -1.
		expect(s.knowledgeSkills.find((k) => k.name === 'Parazoology')?.pool).toBe(0);
		const int = s.attributes.find((a) => a.abbrev === 'INT')!.totalValue;
		expect(s.knowledgeSkills.find((k) => k.name === 'Spanish')?.pool).toBe(int - 1);
	});

	it('resists drain with BOD + WIL as an adept, and by tradition as a mystic adept', () => {
		const drain = (over: Parameters<typeof sheetOf>[0]) => {
			const s = sheetOf({
				magEnabled: true,
				adept: true,
				attributes: attrs({ BOD: 5, WIL: 4, CHA: 3 }),
				tradition: { name: 'Shinto', drain: '{WIL} + {CHA}' },
				...over
			});
			return {
				kind: s.magic!.kind,
				attributes: s.magic!.drainAttributes,
				pool: s.magic!.drainPool,
				parts: s.formulas.drain?.[0]?.parts.map((p) => [p.label, p.value])
			};
		};
		const total = (a: string) =>
			sheetOf({ attributes: attrs({ BOD: 5, WIL: 4, CHA: 3 }) }).attributes.find(
				(x) => x.abbrev === a
			)!.totalValue;
		const [bod, wil, cha] = ['BOD', 'WIL', 'CHA'].map(total) as [number, number, number];
		expect(bod).not.toBe(cha);
		const adept = {
			kind: 'Adept',
			attributes: '{BOD} + {WIL}',
			pool: bod + wil,
			parts: [
				['BOD', bod],
				['WIL', wil]
			]
		};
		expect(drain({})).toEqual(adept);
		expect(drain({ tradition: undefined })).toEqual(adept);
		expect(drain({ magician: true })).toEqual({
			kind: 'Mystic Adept',
			attributes: '{WIL} + {CHA}',
			pool: wil + cha,
			parts: [
				['WIL', wil],
				['CHA', cha]
			]
		});
	});

	it('applies spell dice pool, damage and drain improvements (Spell.RelevantImprovements)', () => {
		const doc = newCharacter({
			buildMethod: 'Priority',
			metatype: human,
			priorities: { special: 'C', talent: 'Magician' },
			magEnabled: true,
			magician: true,
			skills: [{ sourceId: '', name: 'Spellcasting', base: 4 }],
			tradition: { name: 'Hermetic' },
			qualities: [
				{ id: 'q1', sourceId: '', name: 'Quick Healer', type: 'Positive' },
				{ id: 'q2', sourceId: '', name: 'Death Dealer', type: 'Positive' },
				{ id: 'q3', sourceId: '', name: 'Witness My Hate', type: 'Positive' }
			],
			spells: [
				{ id: 's1', sourceId: '', name: 'Manabolt' },
				{ id: 's2', sourceId: '', name: 'Heal', limited: true },
				{ id: 's3', sourceId: '', name: 'Powerbolt', extended: true }
			]
		} as Parameters<typeof newCharacter>[0]);
		const { improvements } = collectImprovements(doc, rules);
		const s = buildSheet(doc, { rules, improvements });
		const plain = buildSheet(doc, { rules, improvements: [] });
		const [mana, heal, power] = s.magic!.spells;
		const [mana0, heal0] = plain.magic!.spells;
		expect(heal!.pool).toBe(heal0!.pool + 2);
		expect(heal0!.dv).toBe('F-6');
		// Death Dealer (+1 combat damage) and Witness My Hate (+2 to direct, non-area damage).
		expect(mana!.damage).toBe('3P');
		expect(mana0!.damage).toBe('P');
		expect(mana!.dv).not.toBe(mana0!.dv);
		expect(power!.dv).not.toBe(mana!.dv);
	});

	it('adds free and suggested specializations (Skill.CGLSpecializations)', () => {
		const doc = newCharacter({
			buildMethod: 'Priority',
			metatype: human,
			skills: [
				{ sourceId: '', name: 'Unarmed Combat', base: 3 },
				{ sourceId: '', name: 'Etiquette', base: 2, specializations: [{ name: 'Street' }] }
			],
			martialArts: [{ id: 'm1', sourceId: '', name: '52 Blocks', techniques: [] }]
		} as Parameters<typeof newCharacter>[0]);
		const extra = improvement({
			type: 'SkillSpecialization',
			improvedName: 'Etiquette',
			uniqueName: 'Moroccan',
			source: 'Quality',
			sourceName: 'lm'
		});
		const improvements = [...collectImprovements(doc, rules).improvements, extra];
		const s = buildSheet(doc, { rules, improvements });
		const unarmed = s.skills.find((k) => k.name === 'Unarmed Combat')!;
		expect(unarmed.suggestedSpecializations).toContain('52 Blocks');
		expect(unarmed.suggestedSpecializations).toContain('Blocking');
		expect(unarmed.specializations).toEqual([]);
		const etiquette = s.skills.find((k) => k.name === 'Etiquette')!;
		expect(etiquette.specializations.map((x) => [x.name, x.free])).toEqual([
			['Street', undefined],
			['Moroccan', true]
		]);
		const free = buildSheet(doc, {
			rules,
			improvements,
			settings: { freeMartialArtSpecialization: true }
		});
		expect(free.skills.find((k) => k.name === 'Unarmed Combat')!.specializations[0]).toMatchObject({
			name: '52 Blocks',
			free: true,
			pool: unarmed.pool + 2
		});
	});

	it('gives a weapon focus its dice and applies weapon accuracy improvements', () => {
		const doc = newCharacter({
			buildMethod: 'Priority',
			metatype: human,
			skills: [{ sourceId: '', name: 'Blades', base: 3 }],
			weapons: [
				{ id: 'w1', sourceId: '', name: 'Combat Knife' },
				{ id: 'w2', sourceId: '', name: 'Katana' }
			],
			gear: [
				{
					id: 'g1',
					sourceId: '',
					name: 'Weapon Focus',
					rating: 3,
					extra: 'Katana',
					bonded: true,
					children: []
				}
			]
		} as Parameters<typeof newCharacter>[0]);
		expect(itemPrompt(rules.find('gear', '', 'Weapon Focus')!.node, doc, rules)).toEqual({
			kind: 'choice',
			label: 'Weapon',
			options: ['Combat Knife', 'Katana']
		});
		const { improvements } = collectImprovements(doc, rules);
		const s = buildSheet(doc, { rules, improvements });
		const plain = buildSheet(doc, { rules, improvements: [] });
		expect(s.weapons[1]!.pool).toBe(plain.weapons[1]!.pool + 3);
		expect(s.weapons[0]!.pool).toBe(plain.weapons[0]!.pool);
		expect(s.weapons[1]!.breakdown).toContainEqual({ label: 'Weapon Focus', value: 3 });
		// It needs to be bonded and equipped.
		for (const off of [{ bonded: false }, { equipped: false }]) {
			const idle = { ...doc, gear: [{ ...doc.gear[0]!, ...off }] };
			expect(collectImprovements(idle, rules).improvements).toEqual([]);
		}
		const imp = (type: ImprovementType, improvedName: string, value: number) =>
			improvement({ type, improvedName, source: 'Quality', sourceName: 'q', value });
		const list = [
			imp('WeaponSkillAccuracy', 'Blades', 1),
			imp('WeaponSkillAccuracy', 'Katana', 1),
			imp('WeaponAccuracy', '[contains]kata', 1),
			imp('WeaponAccuracy', 'Katana', 5)
		];
		expect(weaponAccuracy('7', 'Katana', 'Blades', list)).toBe('10');
		expect(weaponAccuracy('7', 'Knife', '', list)).toBe('7');
		expect(weaponAccuracy('Physical', 'Katana', 'Blades', list)).toBe('Physical');
	});

	it('lists metamagics a tradition or quality grants (addmetamagic)', () => {
		const doc = newCharacter({
			buildMethod: 'Priority',
			metatype: human,
			priorities: { special: 'C', talent: 'Magician' },
			magEnabled: true,
			magician: true,
			tradition: { name: 'Christian Theurgy [Traditional]' },
			qualities: [{ id: 'q1', sourceId: '', name: 'Seer', type: 'Positive' }]
		} as Parameters<typeof newCharacter>[0]);
		const { improvements } = collectImprovements(doc, rules);
		const s = buildSheet(doc, { rules, improvements });
		expect(s.magic!.metamagics.map((m) => [m.name, m.free])).toEqual(
			expect.arrayContaining([
				['Exorcism', true],
				['Psychometry', true],
				['Sensing', true]
			])
		);
		expect(s.magic!.metamagics.find((m) => m.name === 'Exorcism')!.source).toBeTruthy();
	});

	it('lists critter powers that qualities give, and limits spirits (Elementalist)', () => {
		const doc = newCharacter({
			buildMethod: 'Priority',
			metatype: human,
			priorities: { special: 'C', talent: 'Magician' },
			magEnabled: true,
			magician: true,
			tradition: { name: 'Hermetic' },
			qualities: [
				{
					id: 'q1',
					sourceId: '',
					name: 'Infected: Banshee',
					type: 'Positive',
					extra: 'Enhanced Senses (Smell)'
				},
				{ id: 'q2', sourceId: '', name: 'Elementalist (Air)', type: 'Positive' }
			],
			critterPowers: [{ id: 'c1', sourceId: '', name: 'Fear', rating: 1 }]
		} as Parameters<typeof newCharacter>[0]);
		const { improvements } = collectImprovements(doc, rules);
		const s = buildSheet(doc, { rules, improvements });
		expect(s.critterPowers[0]).toMatchObject({ name: 'Fear', rating: 1 });
		expect(s.critterPowers.slice(1).every((c) => c.free)).toBe(true);
		expect(s.critterPowers.map((c) => [c.name, c.extra])).toEqual(
			expect.arrayContaining([
				['Essence Drain', undefined],
				['Vulnerability', 'Silver'],
				['Enhanced Senses', 'Smell']
			])
		);
		expect(spiritOptions(doc, rules).names.length).toBeGreaterThan(1);
		expect(spiritOptions(doc, rules, improvements).names).toEqual(['Spirit of Air']);
		const added = [
			...improvements.filter((i) => i.type !== 'LimitSpiritCategory'),
			improvement({
				type: 'AddSpirit',
				improvedName: 'Spirit of Man',
				source: 'Quality',
				sourceName: 'q'
			})
		];
		expect(spiritOptions(doc, rules, added).names).toContain('Spirit of Man');
		expect(
			spiritOptions({ ...doc, magEnabled: false, resEnabled: true }, rules, added).names
		).not.toContain('Spirit of Man');
		const prompt = (name: string) => itemPrompt(rules.find('quality', '', name)!.node, doc, rules);
		expect(prompt('Infected: Banshee')).toMatchObject({ kind: 'choice', label: 'Power' });
		expect((prompt('Infected: Banshee') as { options: string[] }).options).toContain(
			'Enhanced Senses (Smell)'
		);
		expect(prompt('Elementalist (Air)')).toBeUndefined();
		expect((prompt('Dark Ally') as { options: string[] }).options).toContain('Spirit of Air');
		expect(prompt('Apprentice')).toMatchObject({ kind: 'choice', label: 'Spirit' });
	});

	it('works out spell drain values', () => {
		expect(spellDv('F-3', 0, false, false, false)).toBe('F-3');
		expect(spellName({ name: 'Increase [Attribute]', extra: 'LOG' })).toBe('Increase Logic');
		expect(spellName({ name: '[Sense] Cryptesthesia', extra: 'Hearing' })).toBe(
			'Hearing Cryptesthesia'
		);
		expect(spellName({ name: 'Manabolt', extra: 'Barehanded' })).toBe('Manabolt (Barehanded)');
		expect(spellName({ name: 'Manabolt' })).toBe('Manabolt');
		expect(spellDv('F-3', 3, true, false, false)).toBe('F');
		expect(spellDv('F-3', 4, true, false, false)).toBe('F+1');
		expect(spellDv('F', 0, false, true, false)).toBe('F-2');
		expect(spellDv('3', 0, false, false, false)).toBe('3');
		expect(spellDv('3', -2, true, false, false)).toBe('2');
		expect(spellDv('3', 0, false, false, true)).toBe('5');
		expect(spellDv('(F/2)-1', 1, true, false, false)).toBe('(F/2)-1+1');
		expect(spellDv('(F/2)-1', 0, false, false, false)).toBe('(F/2)-1');
		expect(['F-3', 'F', 'F+2', 'L+1', 'F-6', '0'].map((dv) => drainAt(dv, 6))).toEqual([
			3, 6, 8, 7, 2, 0
		]);
		expect(drainAt('Special', 6)).toBeUndefined();
		const imp = (type: ImprovementType, improvedName: string) =>
			improvement({ type, improvedName, source: 'Quality', sourceName: 'q', value: 1 });
		const list = [
			imp('SpellDescriptorDrain', 'Direct,NOT(Area)'),
			imp('SpellDescriptorDrain', 'Mana'),
			imp('DrainValue', 'Other'),
			imp('SpellDicePool', 'id-1'),
			imp('Attribute', 'BOD')
		];
		const names = (d: string) =>
			spellImprovements(list, { name: 'X', sourceId: 'id-1' }, 'Combat', d).map(
				(i) => i.improvedName
			);
		expect(names('Direct')).toEqual(['Direct,NOT(Area)', 'id-1']);
		expect(names('Direct, Area')).toEqual(['id-1']);
		expect(names('Mana')).toEqual(['Mana', 'id-1']);
		expect(names('')).toEqual(['id-1']);
	});

	it('builds an adept and a technomancer', () => {
		const adept = sheetOf(
			{
				magEnabled: true,
				adept: true,
				attributes: attrs({ MAG: 4 }),
				powers: [{ id: 'p1', sourceId: '', name: 'Improved Reflexes', rating: 2 }]
			},
			[imp('AdeptPowerPoints', 1)]
		);
		expect(adept.magic!.kind).toBe('Adept');
		expect(adept.magic!.powers[0]!.points).toBeGreaterThan(0);
		expect(adept.magic!.powerPoints!.available).toBe(adept.specialAttributes[0]!.totalValue + 1);

		// Mystic Armor at 4 with a lower MAG counts only MAG levels (Power.TotalMaximumLevels); the improvements
		// collected at rating 4 are made again at 2.
		const armor = (mag: number) => {
			const doc = newCharacter({
				buildMethod: 'Priority',
				metatype: human,
				magEnabled: true,
				adept: true,
				attributes: attrs({ MAG: mag }),
				powers: [{ id: 'ma', sourceId: '', name: 'Mystic Armor', rating: 4 }]
			});
			const improvements = collectImprovements(doc, rules).improvements;
			const sheet = buildSheet(doc, { rules, improvements });
			const total = sheet.specialAttributes.find((a) => a.abbrev === 'MAG')!.totalValue;
			return { armor: sheet.derived.armor, levels: Math.min(4, total) };
		};
		const none = sheetOf({}).derived.armor;
		expect(armor(6).armor - none).toBe(4);
		const low = armor(1);
		expect(low.levels).toBeLessThan(4);
		expect(low.armor - none).toBe(low.levels);

		const techno = sheetOf({
			resEnabled: true,
			technomancer: true,
			attributes: attrs({ RES: 5, LOG: 4 }),
			skills: [{ sourceId: '', name: 'Software', base: 4 }],
			tradition: { name: 'Default', drain: 'WIL + RES' },
			complexForms: [{ id: 'cf1', sourceId: '', name: 'Puppeteer' }]
		});
		expect(techno.magic!.kind).toBe('Technomancer');
		expect(techno.magic!.complexForms[0]).toMatchObject({ pool: 9 });
		expect(techno.magic!.drainPool).toBe(7);
	});

	it('marks a quality that cyberware suppresses (Quality.Suppressed)', () => {
		const doc = newCharacter({
			buildMethod: 'Priority',
			metatype: human,
			qualities: [
				{
					id: 'q1',
					sourceId: '8ec5c9bb-aeb9-42f2-a436-a60f764adfe4',
					name: 'Low-Light Vision',
					type: 'Positive'
				}
			],
			cyberware: [
				{ id: 'c1', sourceId: '', name: 'Cybereyes Basic System', rating: 1, grade: 'Standard' }
			]
		} as Parameters<typeof newCharacter>[0]);
		const { improvements } = collectImprovements(doc, rules);
		const s = buildSheet(doc, { rules, improvements });
		expect(s.qualities[0]).toMatchObject({
			name: 'Low-Light Vision',
			suppressedBy: 'Cybereyes Basic System'
		});
		const plain = buildSheet({ ...doc, cyberware: [] }, { rules, improvements: [] });
		expect(plain.qualities[0]!.suppressedBy).toBeUndefined();
	});

	it('keeps items that are not in the ruleset, using their snapshot', () => {
		const s = sheetOf({
			weapons: [
				{
					id: 'w1',
					sourceId: '',
					name: 'Homebrew Blaster',
					snapshot: {
						n: 'weapon',
						c: [
							{ n: 'category', t: 'Heavy Pistols' },
							{ n: 'damage', t: '9P' }
						]
					}
				}
			],
			vehicles: [{ id: 'v1', sourceId: '', name: 'Dodge Scoot (Scooter)' }]
		});
		// Unrated Pistols defaults: AGI 1 - 1.
		expect(s.weapons[0]).toMatchObject({ damage: '9P', skill: 'Pistols', pool: 0 });
		expect(s.vehicles[0]!.handling).toBe('4/3');
	});
});
