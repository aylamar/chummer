// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { computeAttribute, type AttributeContext, type AttributeInput } from './attributes.ts';
import { newCharacter } from './character.ts';
import { computeDerived, type ArmorInput, type DerivedInput } from './derived.ts';
import {
	attributeFormula,
	closeParts,
	derivedFormulas,
	improvementNamer,
	type Formula
} from './formulas.ts';
import { improvement, type Improvement, type ImprovementType } from './improvement.ts';

const imp = (type: ImprovementType, value: number, f: Partial<Improvement> = {}) =>
	improvement({ type, source: 'Quality', sourceName: 'Quality', value, ...f });
const name = (i: Improvement) => i.sourceName;

const ATTRS: Record<string, number> = {
	...{ BOD: 4, AGI: 5, REA: 4, STR: 3 },
	...{ CHA: 3, INT: 4, LOG: 3, WIL: 4, DEP: 5 }
};
const formulas = (extra: Partial<DerivedInput> = {}, ware: string[] = []) => {
	const input: DerivedInput = {
		improvements: [],
		attributeTotal: (a) => ATTRS[a] ?? 0,
		essenceMaximum: 6,
		movement: { walk: '2/1/0', run: '4/0/0', sprint: '2/1/0' },
		...extra
	};
	return derivedFormulas(input, computeDerived(input), name, ware);
};
/** A formula as text: "BOD 4 | Armor 12 = 16". */
const text = (list: Formula[] | undefined) =>
	(list ?? []).map(
		(f) =>
			`${f.label ? `${f.label}: ` : ''}${f.parts.map((p) => `${p.label} ${p.value}`).join(' | ')} = ${f.total}`
	);

describe('closeParts', () => {
	it('names what is left to the total, and ignores the noise of fractions', () => {
		expect(closeParts([{ label: 'a', value: 7 }], 5, 'Cap')).toEqual([
			{ label: 'a', value: 7 },
			{ label: 'Cap', value: -2 }
		]);
		expect(
			closeParts(
				[0.1, 0.2].map((value) => ({ label: 'x', value })),
				0.3
			)
		).toHaveLength(2);
	});
});

describe('improvementNamer', () => {
	const doc = newCharacter({
		buildMethod: 'Priority',
		metatype: { name: 'Human', category: 'Metahuman' },
		cyberware: [
			{
				...{ id: 'arm', sourceId: '', name: 'Obvious Full Arm', kind: 'Cyberware' },
				children: [{ id: 'str', sourceId: '', name: 'Enhanced Strength', kind: 'Cyberware' }]
			}
		],
		tradition: { sourceId: '', name: 'Hermetic' }
	} as never);
	const nameOf = improvementNamer(doc);
	it('finds the item at any depth', () => {
		expect(nameOf(imp('Armor', 1, { sourceName: 'str' }))).toBe('Enhanced Strength');
		expect(nameOf(imp('Armor', 1, { sourceName: 'tradition' }))).toBe('Hermetic');
	});
	it('says what kind of thing it is when there is no item', () => {
		const of = (f: Partial<Improvement>) => nameOf(imp('Armor', 1, { sourceName: '', ...f }));
		expect(of({ source: 'EssenceLossChargen' })).toBe('Essence loss');
		expect(of({ source: 'MartialArtTechnique' })).toBe('Martial art technique');
		expect(of({ sourceName: 'SEEKER_STR' })).toBe('Redliner');
		expect(of({ custom: true, customName: 'Lucky charm' })).toBe('Lucky charm');
		expect(of({ custom: true })).toBe('Custom improvement');
	});
});

describe('derivedFormulas', () => {
	const armor = (id: string, value: string, extra: Partial<ArmorInput> = {}): ArmorInput => ({
		...{ id, name: id, equipped: true, armorValue: value, totalArmor: Number(value) },
		...extra
	});

	it('shows the armor worn, what is worn with it, the cap and improvements', () => {
		const f = formulas({
			armor: [
				armor('Jacket', '12'),
				armor('Vest', '9'),
				armor('Helmet', '+2'),
				armor('Shield', '+6')
			],
			improvements: [
				imp('Armor', 2, { sourceName: 'Orthoskin' }),
				imp('Armor', 1, { source: 'Armor', sourceName: 'Vest' })
			]
		});
		expect(text(f.armor)).toEqual([
			'Jacket 12 | Helmet 2 | Shield 6 | Accessories add at most your Strength -5 | Orthoskin 2 = 17'
		]);
		expect(text(f.damageResistance)).toEqual(['BOD 4 | Armor 17 = 21']);
	});

	it('shows accessories worn alone, and nothing without armor', () => {
		expect(text(formulas({ armor: [armor('Helmet', '+2')] }).armor)).toEqual(['Helmet 2 = 2']);
		expect(text(formulas().armor)).toEqual([' = 0']);
	});

	it('spells out limits, condition monitors and pools', () => {
		const f = formulas({
			improvements: [imp('PhysicalLimit', 1), imp('StunCM', 1), imp('Memory', 2)],
			physicalCMFilled: 7,
			stunCMFilled: 3,
			sustainingPenalty: -2
		});
		expect(text(f.limitPhysical)).toEqual([
			'(STR 3 × 2 + BOD 4 + REA 4) ÷ 3, rounded up 5 | Quality 1 = 6'
		]);
		expect(text(f.limitSocial)).toEqual(['(CHA 3 × 2 + WIL 4 + Essence 6) ÷ 3, rounded up 6 = 6']);
		expect(text(f.limitAstral)).toEqual(['The higher of Mental 5 and Social 6 6 = 6']);
		expect(text(f.stunCM)).toEqual(['Everyone 8 | WIL 4 ÷ 2, rounded up 2 | Quality 1 = 11']);
		expect(text(f.woundModifier)).toEqual([
			'Physical, 7 of 10 boxes -2 | Stun, 3 of 11 boxes -1 = -3'
		]);
		expect(text(f.memory)).toEqual(['LOG 3 | WIL 4 | Quality 2 | Wounds -3 | Sustaining -2 = 4']);
	});

	it('names the encumbrance in the wound modifier, and leaves out ignored damage', () => {
		const f = formulas({
			carriedWeight: 60,
			physicalCMFilled: 6,
			stunCMFilled: 6,
			improvements: [imp('IgnoreCMPenaltyPhysical', 0), imp('IgnoreCMPenaltyStun', 0)],
			settings: { doEncumbrancePenaltyWoundModifier: true }
		});
		expect(text(f.woundModifier)).toEqual(['Encumbrance -2 = -2']);
	});

	it('shows initiative as a score and dice, with the most dice', () => {
		const f = formulas({
			improvements: [
				imp('Initiative', 2, { sourceName: 'Reflexes' }),
				imp('InitiativeDice', 6, { sourceName: 'Reflexes' }),
				imp('MatrixInitiativeDice', 1, { sourceName: 'Module' })
			],
			activeCommlinkDataProcessing: 5
		});
		expect(text(f.initiative)).toEqual([
			'Score: INT 4 | REA 4 | Reflexes 2 = 10',
			'Dice: Everyone 1 | Reflexes 6 | At most 5 dice -2 = 5'
		]);
		expect(text(f.astralInitiative)).toEqual(['Score: INT 4 × 2 8 = 8', 'Dice: Astral 3 = 3']);
		expect(text(f.matrixInitiativeHot)).toEqual([
			"Score: INT 4 | Device's Data Processing 5 = 9",
			'Dice: Hot sim 4 | Module 1 = 5'
		]);
		const hurt = formulas({ improvements: [imp('Initiative', -20)] });
		expect(text(hurt.initiative)[0]).toBe(
			'Score: INT 4 | REA 4 | Quality -20 | Never below 0 12 = 0'
		);
	});

	it('takes Essence off for each augmentation and penalty', () => {
		const f = formulas(
			{
				cyberwareEssence: [2.4, 0.1, 0],
				improvements: [imp('EssencePenaltyT100', -50, { sourceName: 'Drain' })]
			},
			['Wired Reflexes']
		);
		expect(text(f.essence)).toEqual([
			'Metatype 6 | Drain -0.5 | Wired Reflexes -2.4 | Augmentation -0.1 = 3'
		]);
		const cyborg = formulas({ improvements: [imp('CyborgEssence', 0, { sourceName: 'Cyborg' })] });
		expect(text(cyborg.essence)).toEqual(['Cyborg 0.1 = 0.1']);
	});

	it('shows movement as a rate, and who changes it', () => {
		expect(text(formulas().movement)).toEqual([
			'Walk: AGI 5 × 2 m 10 = 10',
			'Run: AGI 5 × 4 m 20 = 20'
		]);
		const fast = formulas({
			improvements: [imp('RunMultiplier', 1, { improvedName: 'Ground', sourceName: 'Celerity' })]
		});
		expect(text(fast.movement)[1]).toBe('Run: AGI 5 × 5 m (with Celerity) 25 = 25');
		expect(formulas({ agiNatural: 0 }).movement![0]).toEqual({
			label: 'Walk',
			parts: [],
			total: 0
		});
	});

	it('goes by the home node of an A.I.', () => {
		const homeNode = {
			...{ dataProcessing: 6, pilot: 3, handling: 5, body: 12, sensor: 7 },
			...{ physicalCM: 18, matrixCM: 9 }
		};
		const f = formulas({ ai: true, homeNode });
		expect(text(f.limitPhysical)).toEqual(["Home node's Handling 5 = 5"]);
		expect(text(f.limitMental)).toEqual(['Home node 7 = 7']);
		expect(text(f.limitSocial)).toEqual([
			"(CHA 3 + home node's Data Processing 6 + WIL 4 + Essence 6) ÷ 3, rounded up 7 = 7"
		]);
		expect(text(f.physicalCM)).toEqual(['Home node 18 = 18']);
		expect(text(f.stunCM)).toEqual(['Home node 9 = 9']);
		expect(text(f.damageResistance)).toEqual(["Home node's Body 12 | Armor 0 = 12"]);
		expect(text(f.matrixInitiativeHot)).toEqual([
			'Score: INT 4 | Home node 6 = 10',
			'Dice: A.I. 4 = 4'
		]);
		// A node slower than its own Logic does not limit it; nor is a tie the node's.
		const slow = { ...homeNode, dataProcessing: 1, pilot: 2, sensor: 4 };
		expect(text(formulas({ ai: true, homeNode: slow }).limitMental)).toEqual([
			'(LOG 3 × 2 + INT 4 + WIL 4) ÷ 3, rounded up 5 = 5'
		]);
		expect(text(formulas({ ai: true, homeNode: slow }).limitSocial)[0]).toContain(
			"home node's Data Processing 2 "
		);
		// Without one it has no body, and people never go by a device's.
		expect(text(formulas({ ai: true }).damageResistance)).toEqual([
			"Home node's Body 0 | Armor 0 = 0"
		]);
		expect(text(formulas({ homeNode }).limitSocial)[0]).toContain('CHA 3 × 2');
		expect(text(formulas({ ai: true }).physicalCM)).toEqual([
			'Everyone 8 | DEP 5 ÷ 2, rounded up 3 = 11'
		]);
	});
});

describe('attributeFormula', () => {
	const formula = (
		a: Partial<AttributeInput>,
		ctx: Partial<AttributeContext> = {},
		limbs = false
	) => {
		const input = {
			...{ abbrev: 'AGI', metatypeMin: 1, metatypeMax: 6, metatypeAugMax: 10, base: 2, karma: 1 },
			...a
		};
		const improvements = ctx.improvements ?? [];
		const values = computeAttribute(input, { improvements, ...ctx });
		return text([attributeFormula({ input, values, improvements, limbs }, name)])[0];
	};
	const aug = (augmented: number, f: Partial<Improvement> = {}) =>
		imp('Attribute', 0, { improvedName: 'AGI', augmented, ...f });

	it('adds up points, karma and augmentations', () => {
		expect(formula({}, { improvements: [aug(2, { sourceName: 'Muscle Toner' })] })).toBe(
			'Metatype minimum 1 | Points 2 | Raised with karma 1 | Muscle Toner 2 = 6'
		);
	});
	it('says what caps it', () => {
		expect(formula({ base: 7, karma: 0 })).toBe(
			'Metatype minimum 1 | Points 7 | Maximum of 6 -2 = 6'
		);
		expect(formula({}, { improvements: [aug(6)] })).toBe(
			'Metatype minimum 1 | Points 2 | Raised with karma 1 | Quality 6 | Most that augmentations can add -2 = 8'
		);
		expect(formula({ base: 0, karma: 0 }, { improvements: [aug(-3)] })).toBe(
			'Metatype minimum 1 | Quality -3 | Minimum 3 = 1'
		);
	});
	it('averages with cyberlimbs', () => {
		const cyberlimbs = { count: 1, total: 9, maxLimbs: 6 };
		expect(formula({}, { cyberlimbs }, true)).toBe(
			'Metatype minimum 1 | Points 2 | Raised with karma 1 | Average with cyberlimbs 1 = 5'
		);
	});
});
