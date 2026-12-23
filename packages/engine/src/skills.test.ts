// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { improvement, type Improvement } from './improvement.ts';
import {
	computeSkill,
	relevantImprovements,
	type SkillContext,
	type SkillInput
} from './skills.ts';
import { haveCharacters, lookup } from './test-utils/chum5.ts';

/** A skill as skills.xml describes it, e.g. Pistols: AGI, Combat Active, Firearms, can default. */
function fromData(
	name: string,
	fallback: Omit<SkillInput, 'name' | 'basePoints' | 'karmaPoints'>
): SkillInput {
	const rec = haveCharacters ? lookup('skills.xml', name) : undefined;
	const t = (k: string) => rec?.c?.find((c) => c.n === k)?.t;
	return {
		name,
		attribute: t('attribute') ?? fallback.attribute,
		category: t('category') ?? fallback.category,
		group: t('skillgroup') ?? fallback.group,
		allowDefault: t('default') ? t('default') === 'True' : fallback.allowDefault,
		basePoints: 0,
		karmaPoints: 0
	};
}
const pistols = fromData('Pistols', {
	attribute: 'AGI',
	category: 'Combat Active',
	group: 'Firearms',
	allowDefault: true
});
const arcana = fromData('Arcana', {
	attribute: 'LOG',
	category: 'Magical Active',
	group: '',
	allowDefault: false
});
const imp = (type: Improvement['type'], name: string, f: Partial<Improvement> = {}) =>
	improvement({ type, source: 'Quality', sourceName: 'q', improvedName: name, ...f });
const ctx = (
	improvements: Improvement[] = [],
	extra: Partial<SkillContext> = {}
): SkillContext => ({
	improvements,
	attributeTotal: (a) => ({ AGI: 5, LOG: 3 })[a] ?? 0,
	...extra
});

describe('computeSkill', () => {
	it('reads the data record', () => {
		expect(pistols).toMatchObject({
			attribute: 'AGI',
			category: 'Combat Active',
			group: 'Firearms',
			allowDefault: true
		});
		expect(arcana.allowDefault).toBe(false);
	});

	it('adds rating, attribute and pool modifiers', () => {
		const r = computeSkill(
			{ ...pistols, basePoints: 4, karmaPoints: 1 },
			ctx([
				imp('Skill', 'Pistols', { value: 2 }),
				imp('SkillCategory', 'Combat Active', { value: 1 })
			])
		);
		expect(r).toMatchObject({
			base: 4,
			karma: 1,
			learnedRating: 5,
			rating: 5,
			poolModifiers: 3,
			pool: 13,
			ratingMaximum: 6
		});
	});

	it('defaults with -1, or not at all', () => {
		expect(computeSkill(pistols, ctx()).pool).toBe(4);
		expect(computeSkill(arcana, ctx()).pool).toBe(0);
		expect(computeSkill(arcana, ctx([imp('AllowSkillDefault', '')])).pool).toBe(2);
		expect(computeSkill(pistols, ctx([imp('BlockSkillGroupDefault', 'Firearms')])).canDefault).toBe(
			false
		);
		expect(
			computeSkill(pistols, ctx([imp('RemoveSkillCategoryDefaultPenalty', 'Combat Active')])).pool
		).toBe(5);
		expect(computeSkill(pistols, ctx([], { critter: true })).canDefault).toBe(false);
	});

	it('ignores conditional improvements and honours excludes', () => {
		const r = computeSkill(
			{ ...pistols, basePoints: 1 },
			ctx([
				imp('Skill', 'Pistols', { value: 2, condition: 'career' }),
				imp('SkillGroup', 'Firearms', { value: 1, exclude: 'Pistols' }),
				imp('SkillAttribute', 'AGI', { value: 1 }),
				imp('Skill', 'Pistols', { value: 1, addToRating: true })
			])
		);
		expect(r).toMatchObject({ totalBaseRating: 2, poolModifiers: 1, pool: 8 });
	});

	it('uses skill groups, free levels and maximum improvements', () => {
		const r = computeSkill(
			{ ...pistols, groupBase: 2, groupKarma: 1, basePoints: 3 },
			ctx([imp('SkillLevel', 'Pistols', { value: 1 }), imp('Skill', 'Pistols', { max: 1 })], {
				created: true
			})
		);
		expect(r).toMatchObject({ base: 2, karma: 2, ratingMaximum: 13 });
		const broken = computeSkill(
			{ ...pistols, groupBase: 2, basePoints: 1 },
			ctx([], { settings: { usePointsOnBrokenGroups: true } })
		);
		expect(broken.base).toBe(3);
		const strict = computeSkill(
			{ ...pistols, groupKarma: 2, karmaPoints: 3 },
			ctx([], { settings: { strictSkillGroupsInCreateMode: true } })
		);
		expect(strict.karma).toBe(2);
		expect(computeSkill({ ...pistols, knowledge: true, basePoints: 9 }, ctx()).base).toBe(6);
		expect(
			computeSkill({ ...pistols, knowledge: true }, ctx([], { created: true })).ratingMaximum
		).toBe(12);
		// A knowledge skill left without a name gets no free levels (Skill.FreeBase, FreeKarma).
		const free = [
			imp('SkillBase', 'Pistols', { value: 2 }),
			imp('SkillLevel', 'Arcana', { value: 1 })
		];
		const blank = { ...pistols, name: '', knowledge: true, allowDefault: false };
		expect(computeSkill(blank, ctx(free))).toMatchObject({ base: 0, karma: 0, pool: 0 });
	});

	it('takes hardwires and activesofts', () => {
		expect(computeSkill(pistols, ctx([imp('Hardwire', 'Pistols', { value: 4 })])).rating).toBe(4);
		const soft = [
			imp('Skillwire', '', { value: 3 }),
			imp('SkillsoftAccess', '', { value: 6 }),
			imp('Activesoft', 'Pistols', { value: 5 })
		];
		expect(computeSkill(pistols, ctx(soft))).toMatchObject({
			cyberwareRating: 3,
			rating: 3,
			pool: 8
		});
	});

	it('handles native languages, disabled skills and penalties', () => {
		expect(computeSkill({ ...pistols, nativeLanguage: true }, ctx()).pool).toBe(Infinity);
		expect(computeSkill({ ...pistols, enabled: false, basePoints: 3 }, ctx()).pool).toBe(0);
		expect(
			computeSkill(
				{ ...pistols, basePoints: 3 },
				ctx([], { woundModifier: -2, sustainingPenalty: -1 })
			).pool
		).toBe(5);
	});

	it('lists relevant improvements of every kind', () => {
		const all = [
			imp('SwapSkillAttribute', '', { target: 'Pistols' }),
			imp('SkillDisable', 'Pistols'),
			imp('SkillLinkedAttribute', 'AGI'),
			imp('BlockSkillCategoryDefault', 'Combat Active'),
			imp('EnhancedArticulation', ''),
			imp('Skill', 'Pistols', { enabled: false })
		];
		expect(relevantImprovements(pistols, all).map((i) => i.type)).toEqual([
			'SwapSkillAttribute',
			'SkillDisable',
			'SkillLinkedAttribute',
			'BlockSkillCategoryDefault'
		]);
		expect(
			relevantImprovements({ ...pistols, category: 'Physical Active' }, all).map((i) => i.type)
		).toContain('EnhancedArticulation');
	});
});
