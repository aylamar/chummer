// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { buildSettings, checkBuild } from './build.ts';
import { upgradeCosts } from './career.ts';
import { newCharacter, type Character } from './character.ts';
import { collectImprovements } from './collect.ts';
import { applyCommands, type Command } from './commands.ts';
import { improvement, type Improvement } from './improvement.ts';
import {
	activeSkillKarmaCost,
	activeSkillRangeCost,
	attributeKarmaCost,
	attributeUpgradeKarmaCost,
	complexFormKarmaCost,
	knowledgeSkillKarmaCost,
	skillGroupKarmaCost,
	skillGroupUpgradeKarmaCost,
	skillPointCost,
	skillUpgradeKarmaCost,
	spellKarmaCost
} from './karma-costs.ts';
import { buildSheet } from './sheet.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

const K = {
	attribute: 5,
	newActiveSkill: 2,
	improveActiveSkill: 2,
	newKnowledgeSkill: 1,
	improveKnowledgeSkill: 1,
	newSkillGroup: 5,
	improveSkillGroup: 5
};
const imp = (type: Improvement['type'], improvedName: string, value: number, more = {}) =>
	improvement({ type, source: 'Quality', sourceName: 'q', improvedName, value, ...more });

describe('karma costs', () => {
	it('prices skill levels like Skill.RangeCost', () => {
		const pistols = { name: 'Pistols', category: 'Combat Active' };
		// 0 -> 3: 2 (new) + 2*2 + 3*2.
		expect(activeSkillRangeCost(0, 3, pistols, K, [])).toBe(12);
		expect(activeSkillRangeCost(3, 4, pistols, K, [])).toBe(8);
		expect(activeSkillRangeCost(4, 4, pistols, K, [])).toBe(0);
		// Uncouth-style category multiplier doubles; a per-level extra adds per level bought.
		const doubled = [imp('SkillCategoryKarmaCostMultiplier', 'Combat Active', 200)];
		expect(activeSkillRangeCost(0, 3, pistols, K, doubled)).toBe(24);
		const cheaper = [imp('ActiveSkillKarmaCost', '', -1, { max: 5 })];
		expect(activeSkillRangeCost(0, 3, pistols, K, cheaper)).toBe(9);
		// Improvements only count once their minimum is reached.
		const late = [imp('ActiveSkillKarmaCost', 'Pistols', 2, { min: 6 })];
		expect(activeSkillRangeCost(0, 3, pistols, K, late)).toBe(12);
		expect(activeSkillRangeCost(6, 7, pistols, K, late)).toBe(14 + 2);
		// Never below zero.
		expect(activeSkillRangeCost(1, 2, pistols, K, [imp('ActiveSkillKarmaCost', '', -9)])).toBe(0);
	});

	it('pays only the levels around a karma-raised skill group', () => {
		const s = { name: 'Pistols', category: 'Combat Active' };
		// Group raised from 2 to 3 with karma, the skill on to 5.
		expect(
			activeSkillKarmaCost(
				{ ...s, lower: 2, totalBaseRating: 5, group: { karma: 1, upper: 3 } },
				K,
				[]
			)
		).toBe(4 * 2 + 5 * 2);
		expect(activeSkillKarmaCost({ ...s, lower: 0, totalBaseRating: 0 }, K, [])).toBe(0);
		expect(activeSkillKarmaCost({ ...s, lower: 2, totalBaseRating: 3 }, K, [])).toBe(6);
	});

	it('prices knowledge skills with Jack of All Trades minimums', () => {
		const s = { name: 'History', category: 'Academic' };
		expect(knowledgeSkillKarmaCost({ ...s, lower: 0, totalBaseRating: 3 }, K, [])).toBe(1 + 2 + 3);
		expect(knowledgeSkillKarmaCost({ ...s, lower: 0, totalBaseRating: 0 }, K, [])).toBe(0);
		const half = [imp('SkillCategoryKarmaCostMultiplier', 'Academic', 50)];
		expect(knowledgeSkillKarmaCost({ ...s, lower: 0, totalBaseRating: 3 }, K, half)).toBe(3);
		// A minimum lifts what the levels below the bought ones would have cost.
		const min = [imp('KnowledgeSkillKarmaCostMinimum', '', 3)];
		expect(knowledgeSkillKarmaCost({ ...s, lower: 2, totalBaseRating: 3 }, K, min)).toBe(
			3 + (3 - 1) + (3 - 1)
		);
	});

	it('prices skill groups like SkillGroup.CurrentKarmaCost', () => {
		const g = { name: 'Firearms', categories: ['Combat Active'] };
		expect(skillGroupKarmaCost({ ...g, karma: 0, upper: 2 }, K, [])).toBe(0);
		expect(skillGroupKarmaCost({ ...g, karma: 1, upper: 1 }, K, [])).toBe(5);
		expect(skillGroupKarmaCost({ ...g, karma: 2, upper: 2 }, K, [])).toBe(15);
		// The new-group cost applies only to a single first level.
		const k2 = { ...K, newSkillGroup: 10 };
		expect(skillGroupKarmaCost({ ...g, karma: 1, upper: 1 }, k2, [])).toBe(10);
		expect(skillGroupKarmaCost({ ...g, karma: 2, upper: 2 }, k2, [])).toBe(15);
		const doubled = [imp('SkillGroupCategoryKarmaCostMultiplier', 'Combat Active', 200)];
		expect(skillGroupKarmaCost({ ...g, karma: 2, upper: 2 }, K, doubled)).toBe(30);
		expect(
			skillGroupKarmaCost({ ...g, karma: 1, upper: 3 }, K, [
				imp('SkillGroupKarmaCost', 'Firearms', 1)
			])
		).toBe(16);
	});

	it('prices attributes like CharacterAttrib.TotalKarmaCost and UpgradeKarmaCost', () => {
		expect(attributeKarmaCost('BOD', 3, 2, K, [])).toBe(4 * 5 + 5 * 5);
		expect(attributeKarmaCost('BOD', 3, 0, K, [])).toBe(0);
		const cheaper = [imp('AttributeKarmaCost', 'BOD', -1)];
		expect(attributeKarmaCost('BOD', 3, 2, K, cheaper)).toBe(45 - 2);
		expect(
			attributeKarmaCost('BOD', 3, 2, K, [imp('AttributeKarmaCostMultiplier', 'BOD', 50)])
		).toBe(23);
		expect(attributeUpgradeKarmaCost('BOD', 3, 6, K, [])).toBe(20);
		expect(attributeUpgradeKarmaCost('MAG', 0, 6, K, [])).toBe(5);
		expect(attributeUpgradeKarmaCost('BOD', 6, 6, K, [])).toBe(-1);
		expect(attributeUpgradeKarmaCost('BOD', 3, 6, K, cheaper)).toBe(19);
		expect(attributeUpgradeKarmaCost('BOD', 0, 6, K, [imp('AttributeKarmaCost', 'BOD', -9)])).toBe(
			1
		);
	});

	it('prices the next skill and group level in career mode', () => {
		const pistols = {
			name: 'Pistols',
			category: 'Combat Active',
			ratingMaximum: 12,
			knowledge: false
		};
		expect(skillUpgradeKarmaCost({ ...pistols, totalBaseRating: 0 }, K, [])).toBe(2);
		expect(skillUpgradeKarmaCost({ ...pistols, totalBaseRating: 4 }, K, [])).toBe(10);
		expect(skillUpgradeKarmaCost({ ...pistols, totalBaseRating: 12 }, K, [])).toBe(-1);
		// Jack of All Trades: a karma cheaper up to 5, two dearer from 6, at least 1 for knowledge.
		const jack = [
			imp('ActiveSkillKarmaCost', '', -1, { max: 5, condition: '/character/created' }),
			imp('ActiveSkillKarmaCost', '', 2, { min: 6, condition: '/character/created' }),
			imp('KnowledgeSkillKarmaCostMinimum', '', 1, { max: 5, condition: '/character/created' })
		];
		const career = { created: true };
		expect(skillUpgradeKarmaCost({ ...pistols, totalBaseRating: 3 }, K, jack, career)).toBe(7);
		expect(skillUpgradeKarmaCost({ ...pistols, totalBaseRating: 5 }, K, jack, career)).toBe(14);
		// Its conditions keep it out of creation.
		expect(skillUpgradeKarmaCost({ ...pistols, totalBaseRating: 3 }, K, jack)).toBe(8);
		const history = { name: 'History', category: 'Academic', ratingMaximum: 12, knowledge: true };
		expect(skillUpgradeKarmaCost({ ...history, totalBaseRating: 0 }, K, jack, career)).toBe(1);
		const g = { name: 'Firearms', categories: ['Combat Active'], ratingMaximum: 12 };
		expect(skillGroupUpgradeKarmaCost({ ...g, rating: 0 }, K, [])).toBe(5);
		expect(skillGroupUpgradeKarmaCost({ ...g, rating: 2 }, K, [])).toBe(15);
		expect(skillGroupUpgradeKarmaCost({ ...g, rating: 12 }, K, [])).toBe(-1);
		const doubled = [imp('SkillGroupCategoryKarmaCostMultiplier', 'Combat Active', 200)];
		expect(skillGroupUpgradeKarmaCost({ ...g, rating: 2 }, K, doubled)).toBe(30);
	});

	it('prices skill points like Skill.CurrentSpCost', () => {
		const s = { name: 'Con', category: 'Social Active', knowledge: false };
		expect(skillPointCost({ ...s, basePoints: 3, specializations: 1 }, [])).toBe(4);
		const uncouth = [imp('SkillCategoryPointCostMultiplier', 'Social Active', 200)];
		expect(skillPointCost({ ...s, basePoints: 3, specializations: 0 }, uncouth)).toBe(6);
		const street = { name: 'Gangs', category: 'Street', knowledge: true };
		const knocks = [imp('SkillCategoryPointCostMultiplier', 'Street', 50)];
		expect(skillPointCost({ ...street, basePoints: 3, specializations: 0 }, knocks)).toBe(2);
		expect(
			skillPointCost({ ...street, basePoints: 4, specializations: 0 }, [
				imp('KnowledgeSkillPointCost', 'Gangs', 1, { min: 2 })
			])
		).toBe(6);
	});
	it('prices new spells and complex forms like SpellKarmaCost and ComplexFormKarmaCost', () => {
		const k = { spell: 5, newComplexForm: 4 };
		const slinger = [imp('NewSpellKarmaCost', 'Spells', -1)];
		expect(spellKarmaCost('Spells', k, slinger)).toBe(4);
		expect(spellKarmaCost('Rituals', k, slinger)).toBe(5);
		expect(spellKarmaCost('Rituals', k, [imp('NewSpellKarmaCost', '', -2)])).toBe(3);
		// 5 x 0.5 = 2.5 rounds up; the cost never drops below 0.
		expect(spellKarmaCost('Spells', k, [imp('NewSpellKarmaCostMultiplier', 'Spells', 50)])).toBe(3);
		expect(spellKarmaCost('Spells', k, [imp('NewSpellKarmaCost', 'Spells', -9)])).toBe(0);
		expect(complexFormKarmaCost(k, [])).toBe(4);
		expect(complexFormKarmaCost(k, [imp('NewComplexFormKarmaCost', '', -1)])).toBe(3);
		expect(complexFormKarmaCost(k, [imp('NewComplexFormKarmaCostMultiplier', '', 150)])).toBe(6);
	});
});

describe.skipIf(!haveCharacters)('karma costs in a build', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `k-${++n}` };
	const human = { name: 'Human', category: 'Metahuman' };
	const run = (doc: Character, cmds: Command[]) => {
		const d = applyCommands(doc, cmds, ctx);
		const { improvements } = collectImprovements(d, rules);
		const sheet = buildSheet(d, { rules, improvements });
		const check = checkBuild(d, { rules, improvements, sheet });
		return {
			d,
			sheet,
			check,
			spent: Object.fromEntries(check.karmaSpent.map((s) => [s.label, s.karma]))
		};
	};

	it('applies Uncouth and Uneducated to skill karma and skill points', () => {
		const karma = newCharacter({ buildMethod: 'Karma', metatype: human });
		const plain = run(karma, [{ type: 'setSkill', name: 'Con', karma: 2 }]);
		expect(plain.spent['Active skills']).toBe(2 + 4);
		const rude = run(karma, [
			{ type: 'addItem', kind: 'quality', name: 'Uncouth' },
			{ type: 'setSkill', name: 'Con', karma: 2 }
		]);
		expect(rude.spent['Active skills']).toBe(12);
		const dull = run(karma, [
			{ type: 'addItem', kind: 'quality', name: 'Uneducated' },
			{ type: 'setSkill', name: 'Hardware', karma: 1 }
		]);
		expect(dull.spent['Active skills']).toBe(4);
		const priority = newCharacter({ buildMethod: 'Priority', metatype: human });
		const points = run(priority, [
			{ type: 'addItem', kind: 'quality', name: 'Uncouth' },
			{ type: 'setSkill', name: 'Con', base: 3 }
		]);
		expect(points.check.pools.skills?.used).toBe(6);
	});

	it('pays knowledge points past the free ones from skill points with priorities', () => {
		const d = newCharacter({ buildMethod: 'Priority', metatype: human });
		const k = applyCommands(
			d,
			[{ type: 'addKnowledgeSkill', name: 'History', kind: 'Academic' }],
			ctx
		);
		const id = k.knowledgeSkills[0]!.id;
		const r = run(k, [
			{ type: 'setAttribute', abbrev: 'LOG', base: 0 },
			{ type: 'setKnowledgeSkill', id, base: 6 }
		]);
		const free = r.check.pools.knowledge.available;
		expect(r.check.pools.knowledge.used).toBe(Math.min(6, free));
		expect(r.check.pools.skills?.used).toBe(Math.max(0, 6 - free));
		expect(r.spent['Extra knowledge points']).toBeUndefined();
	});

	it('charges a skill raised above its group from the group rating', () => {
		const d = newCharacter({ buildMethod: 'Karma', metatype: human });
		const r = run(d, [
			{ type: 'setSkillGroup', name: 'Firearms', karma: 2 },
			{ type: 'setSkill', name: 'Pistols', karma: 1 }
		]);
		// Group 0 -> 2: 5 + 10. Pistols 2 -> 3: 6.
		expect(r.spent['Skill groups']).toBe(15);
		expect(r.spent['Active skills']).toBe(6);
	});

	it('buys specializations with karma when the skill is marked so', () => {
		const d = newCharacter({ buildMethod: 'Priority', metatype: human });
		const base = applyCommands(
			d,
			[
				{ type: 'setSkill', name: 'Pistols', base: 3 },
				{ type: 'addSpecialization', skill: 'Pistols', name: 'Revolvers' }
			],
			ctx
		);
		expect(run(base, []).check.pools.skills?.used).toBe(4);
		const marked = { ...base, skills: base.skills.map((s) => ({ ...s, buyWithKarma: true })) };
		const r = run(marked, []);
		expect(r.check.pools.skills?.used).toBe(3);
		expect(r.spent.Specializations).toBe(7);
	});

	it('charges spells past the free ones at SpellKarmaCost, rituals and preparations apart', () => {
		const mage = applyCommands(
			newCharacter({ buildMethod: 'Priority', metatype: human }),
			[
				{ type: 'setPriority', category: 'special', value: 'A' },
				{ type: 'setTalent', talent: 'Magician' },
				{ type: 'setTradition', name: 'Hermetic' },
				{ type: 'setSkill', name: 'Spellcasting', base: 1 }
			],
			ctx
		);
		const spell = (name: string): Command => ({ type: 'addItem', kind: 'spell', name });
		const free = run(mage, []).check.pools.spells!.available;
		const names = [
			'Manabolt',
			'Stunbolt',
			'Powerbolt',
			'Manaball',
			'Stunball',
			'Powerball',
			'Heal',
			'Detect Life',
			'Increase Reflexes',
			'Armor',
			'Levitate',
			'Clairvoyance',
			'Mind Probe',
			'Physical Barrier'
		].slice(0, free + 2);
		const cmds = names.map(spell);
		expect(run(mage, cmds).spent.Spells).toBe(10);
		const slinger = run(mage, [
			{ type: 'addItem', kind: 'quality', name: 'Dedicated Spellslinger' },
			...cmds
		]);
		// Dedicated Spellslinger (10 karma) can be bought with spell points, so two free spells
		// pay for it (Character.PositiveQualityKarma) and four spells are paid at 4 karma.
		// Its Spellcasting of 1 gives one spell for free.
		expect(slinger.spent.Spells).toBe(12);
		expect(slinger.spent['Positive qualities'] ?? 0).toBe(0);
		// The ritual is not a "Spells" spell, so Dedicated Spellslinger does not discount it.
		const ritual = run(mage, [
			{ type: 'addItem', kind: 'quality', name: 'Dedicated Spellslinger' },
			...cmds,
			spell('Ward')
		]);
		expect(ritual.spent.Spells).toBe(12 + 5);
	});

	it('uses the cost improvements for career upgrades', () => {
		const d = newCharacter({ buildMethod: 'Karma', metatype: human });
		const done = applyCommands(
			d,
			[
				{ type: 'addItem', kind: 'quality', name: 'Uncouth' },
				{ type: 'setSkill', name: 'Con', karma: 2 }
			],
			ctx
		);
		const created = { ...done, created: true };
		const { improvements } = collectImprovements(created, rules);
		const costs = upgradeCosts(created, buildSheet(created, { rules, improvements }), rules);
		expect(costs.skills.Con).toBe(3 * 2 * 2);
		// Uneducated-style group category multipliers aside, Firearms is a plain new group.
		expect(costs.skillGroups.Firearms).toBe(5);
		expect(costs.attributes.BOD).toBe(10);
		expect(buildSettings(created, rules).karma.attribute).toBe(5);
	});
});
