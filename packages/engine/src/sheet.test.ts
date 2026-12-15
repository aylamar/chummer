// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { newCharacter, type CharacterInput } from './character.ts';
import { collectImprovements } from './collect.ts';
import { improvement, type Improvement } from './improvement.ts';
import type { ImprovementType } from './improvement-types.ts';
import { buildSheet, fillAttributes, weaponSkillName } from './sheet.ts';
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
				{ id: 'k2', name: 'Magical Theory', type: 'Academic', base: 3 }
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
