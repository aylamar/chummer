// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { computeAttribute, type AttributeInput } from './attributes.ts';
import { improvement, valueOf, type Improvement } from './improvement.ts';
import { cyberlimbTotals, isLimb, limbAttributeTotal, type LimbWare } from './limbs.ts';
import {
	characterFiles,
	characterText,
	haveCharacters,
	limbWare,
	loadCharacter,
	savedAttributes,
	savedImprovements
} from './test-utils/chum5.ts';

const human = (abbrev: string, extra: Partial<AttributeInput> = {}): AttributeInput => ({
	abbrev,
	metatypeMin: 1,
	metatypeMax: 6,
	metatypeAugMax: 10,
	base: 0,
	karma: 0,
	...extra
});
const attr = (name: string, f: Partial<Improvement>) =>
	improvement({
		type: 'Attribute',
		source: 'Cyberware',
		sourceName: 'x',
		improvedName: name,
		...f
	});

describe('computeAttribute', () => {
	it('adds base, karma and augmentations within the limits', () => {
		const r = computeAttribute(human('AGI', { base: 3, karma: 1 }), {
			improvements: [attr('AGI', { augmented: 3 })]
		});
		expect(r).toMatchObject({
			value: 5,
			attributeModifiers: 3,
			totalValue: 8,
			totalMinimum: 1,
			totalMaximum: 6,
			totalAugmentedMaximum: 10
		});
		const capped = computeAttribute(human('AGI', { base: 10 }), {
			improvements: [attr('AGI', { augmented: 9 })]
		});
		expect(capped).toMatchObject({ value: 6, attributeModifiers: 4, totalValue: 10 });
	});

	it('applies minimum, maximum and augmented maximum modifiers', () => {
		const r = computeAttribute(human('STR'), {
			improvements: [
				attr('STR', { min: 1, max: 1, augmentedMax: 1 }),
				attr('STRBase', { augmented: 1, max: 1 })
			]
		});
		expect(r).toMatchObject({
			totalMinimum: 2,
			totalMaximum: 8,
			totalAugmentedMaximum: 13,
			value: 3,
			totalBase: 2
		});
	});

	it('uses ReplaceAttribute, free levels and max clamps', () => {
		const rep = improvement({
			type: 'ReplaceAttribute',
			source: 'Quality',
			sourceName: 'q',
			improvedName: 'BOD',
			min: 2,
			max: 9,
			augmentedMax: 12
		});
		const r = computeAttribute(human('BOD'), { improvements: [rep] });
		expect(r).toMatchObject({
			metatypeMinimum: 2,
			metatypeMaximum: 9,
			metatypeAugmentedMaximum: 12
		});
		expect(
			computeAttribute(human('BOD', { shapeshifter: true }), { improvements: [rep] })
				.metatypeMaximum
		).toBe(6);
		const free = improvement({
			type: 'Attributelevel',
			source: 'Quality',
			sourceName: 'q',
			improvedName: 'LOG',
			value: 2
		});
		expect(computeAttribute(human('LOG'), { improvements: [free] }).value).toBe(3);
		const clamp = improvement({
			type: 'AttributeMaxClamp',
			source: 'Quality',
			sourceName: 'q',
			improvedName: 'AGI'
		});
		const c = computeAttribute(human('AGI', { base: 5 }), {
			improvements: [clamp, attr('AGI', { augmented: 4 })]
		});
		expect(c).toMatchObject({ totalAugmentedMaximum: 6, attributeModifiers: 0, totalValue: 6 });
	});

	it('handles essence maximum, cyberzombies, A.I. edge and zero values', () => {
		const ess = improvement({ type: 'EssenceMax', source: 'Quality', sourceName: 'q', value: 1 });
		expect(
			computeAttribute(human('ESS', { metatypeMax: 6 }), { improvements: [ess] }).metatypeMaximum
		).toBe(7);
		expect(
			computeAttribute(human('MAG', { base: 5 }), {
				improvements: [],
				metatypeCategory: 'Cyberzombie'
			})
		).toMatchObject({ totalValue: 1, totalMinimum: 1, totalMaximum: 1 });
		const edg = computeAttribute(human('EDG', { metatypeMin: 0 }), {
			improvements: [],
			ai: true,
			depthTotal: 4
		});
		expect(edg).toMatchObject({
			metatypeMaximum: 4,
			metatypeAugmentedMaximum: 4,
			totalMinimum: 0,
			totalValue: 0
		});
		const loss = attr('MAG', { max: -2 });
		expect(
			computeAttribute(human('MAG', { metatypeMin: 0, metatypeMax: 1 }), { improvements: [loss] })
		).toMatchObject({ totalMaximum: 0, totalValue: 0 });
		const neg = attr('BOD', { augmented: -3 });
		expect(computeAttribute(human('BOD'), { improvements: [neg] }).totalValue).toBe(1);
		expect(
			computeAttribute(human('BOD'), { improvements: [{ ...neg, custom: true }] }).totalValue
		).toBe(0);
		const enc = attr('AGI', { augmented: -3, source: 'ArmorEncumbrance' });
		expect(computeAttribute(human('AGI'), { improvements: [enc] }).totalValue).toBe(0);
		expect(
			computeAttribute(human('BOD', { metatypeMin: 0 }), { improvements: [], critter: true })
				.totalMinimum
		).toBe(0);
		expect(
			computeAttribute(human('BOD', { metatypeMin: -1 }), {
				improvements: [],
				unclampAttributeMinimum: true
			}).totalBase
		).toBe(1);
	});
});

const limb = (slot: string, extra: Partial<LimbWare> = {}): LimbWare => ({
	name: 'Cyberarm',
	category: 'Cyberlimb',
	limbSlot: slot,
	limbSlotCount: 1,
	inheritAttributes: false,
	rating: 0,
	children: [],
	...extra
});

describe('cyberlimbs', () => {
	const ctx = { maxLimbs: 6, totalMaximum: 6, totalAugmentedMaximum: 10 };
	it('uses base 3, customization and enhancement', () => {
		const arm = limb('arm', {
			children: [
				{ ...limb(''), name: 'Customized Agility', category: 'Cyberlimb Enhancement', rating: 6 },
				{ ...limb(''), name: 'Enhanced Agility', category: 'Cyberlimb Enhancement', rating: 3 }
			]
		});
		expect(limbAttributeTotal(arm, 'AGI', ctx)).toBe(9);
		expect(limbAttributeTotal(arm, 'STR', ctx)).toBe(3);
		expect(limbAttributeTotal(arm, 'AGI', { ...ctx, bonus: 4 })).toBe(10);
		expect(limbAttributeTotal({ ...limb(''), category: 'Bodyware' }, 'AGI', ctx)).toBe(0);
	});

	it('averages limbs with the natural value and skips unplugged or excluded ones', () => {
		const ware = [
			limb('arm'),
			limb('arm'),
			limb('skull'),
			{ ...limb('leg'), plugsIntoModularMount: 'leg' },
			{ ...limb(''), category: 'Bodyware', children: [limb('hand')] }
		];
		const t = cyberlimbTotals(ware, 'STR', { ...ctx, excludeLimbSlots: ['skull'] });
		expect(t).toEqual({ count: 3, total: 9, maxLimbs: 6 });
		const torso = {
			...limb(''),
			category: 'Cyberlimb',
			inheritAttributes: true,
			children: [limb('arm'), limb('arm', { minStrength: 5 })]
		};
		expect(isLimb(torso)).toBe(true);
		expect(limbAttributeTotal(torso, 'STR', ctx)).toBe(4);
		expect(
			computeAttribute(human('STR', { base: 1 }), { improvements: [], cyberlimbs: t }).totalValue
		).toBe(3);
		expect(
			computeAttribute(human('STR'), {
				improvements: [],
				cyberlimbs: { count: 6, total: 0, maxLimbs: 6 }
			}).totalValue
		).toBe(0);
	});
});

describe.skipIf(!haveCharacters)('attribute totals match Chummer for the sample characters', () => {
	it('matches at least 95% and lists every difference', async () => {
		let total = 0;
		let matched = 0;
		const lines: string[] = [];
		for (const file of characterFiles()) {
			const ch = loadCharacter(file);
			const improvements = savedImprovements(ch);
			const created = characterText(ch, 'created') === 'True';
			const ware = limbWare(ch);
			const maxLimbs = 6 + valueOf(improvements, 'AddLimb', { created }).value;
			for (const a of savedAttributes(ch)) {
				if (a.abbrev === 'ESS') continue;
				const limbs = a.abbrev === 'AGI' || a.abbrev === 'STR' ? a.abbrev : undefined;
				const r = computeAttribute(
					{ ...a, shapeshifter: a.category === 'Shapeshifter' },
					{
						improvements,
						created,
						metatypeCategory: characterText(ch, 'metatypecategory'),
						critter: characterText(ch, 'critter') === 'True',
						cyberlimbs: limbs
							? (m) =>
									cyberlimbTotals(ware, limbs, {
										maxLimbs,
										...m,
										bonus: valueOf(improvements, 'CyberlimbAttributeBonus', {
											created,
											improvedName: limbs
										}).value
									})
							: undefined
					}
				);
				total++;
				if (r.totalValue === a.totalValue) matched++;
				else
					lines.push(
						`- ${file} ${a.abbrev}: engine ${r.totalValue}, Chummer ${a.totalValue} (base ${a.base}, karma ${a.karma})`
					);
			}
		}
		const pct = (100 * matched) / total;
		const report = [
			'# Attribute accuracy against Chummer sample characters',
			'',
			'Generated by `packages/engine/src/attributes.test.ts` from the saved choices and improvements.',
			'Cyberlimbs use the current default of 6 limbs; characters made with a 4 or 5 limb setting',
			'differ. Davis Jones is an old save whose base points are stored differently.',
			'',
			`**${matched} of ${total} attribute totals match (${pct.toFixed(1)}%).**`,
			'',
			...lines,
			''
		].join('\n');
		await expect(report).toMatchFileSnapshot('../reports/attribute-accuracy.md');
		expect(pct).toBeGreaterThanOrEqual(95);
	});
});
