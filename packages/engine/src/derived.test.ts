// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import {
	armorEncumbrance,
	attributeEssence,
	computeArmor,
	computeDerived,
	computeEssence,
	computeMovement,
	divAwayFromZero,
	type ArmorInput,
	type DerivedInput
} from './derived.ts';
import { improvement, type Improvement, type ImprovementType } from './improvement.ts';
import {
	characterFiles,
	characterText,
	haveCharacters,
	loadCharacter,
	savedAttributes,
	savedImprovements
} from './test-utils/chum5.ts';

const imp = (type: ImprovementType, value: number, f: Partial<Improvement> = {}) =>
	improvement({ type, source: 'Quality', sourceName: 'q', value, ...f });

const ATTRS: Record<string, number> = {
	BOD: 4,
	AGI: 5,
	REA: 4,
	STR: 3,
	CHA: 3,
	INT: 4,
	LOG: 3,
	WIL: 4,
	DEP: 5
};

const base = (extra: Partial<DerivedInput> = {}, attrs: Record<string, number> = {}) => {
	const all = { ...ATTRS, ...attrs };
	return {
		improvements: [],
		attributeTotal: (a: string) => all[a] ?? 0,
		essenceMaximum: 6,
		movement: { walk: '2/1/0', run: '4/0/0', sprint: '2/1/0' },
		...extra
	} satisfies DerivedInput;
};

describe('divAwayFromZero', () => {
	it('rounds away from zero', () => {
		expect(divAwayFromZero(10, 3)).toBe(4);
		expect(divAwayFromZero(9, 3)).toBe(3);
		expect(divAwayFromZero(-10, 3)).toBe(-4);
		expect(divAwayFromZero(10, -3)).toBe(-4);
		expect(divAwayFromZero(0, 3)).toBe(0);
		expect(() => divAwayFromZero(1, 0)).toThrow();
	});
});

describe('computeDerived', () => {
	it('works out an unaugmented human', () => {
		const d = computeDerived(base());
		expect(d).toMatchObject({
			essence: 6,
			// (3*2+4+4)/3 = 4.67 -> 5; (3*2+4+4)/3 -> 5; (3*2+4+6)/3 = 5.33 -> 6
			limitPhysical: 5,
			limitMental: 5,
			limitSocial: 6,
			limitAstral: 6,
			physicalCM: 10,
			stunCM: 10,
			cmOverflow: 5,
			cmThreshold: 3,
			woundModifier: 0,
			initiativeValue: 8,
			initiativeDice: 1,
			astralInitiativeValue: 8,
			astralInitiativeDice: 3,
			matrixInitiativeValue: 8,
			matrixInitiativeDice: 1,
			matrixInitiativeColdValue: 4,
			matrixInitiativeColdDice: 3,
			matrixInitiativeHotDice: 4,
			composure: 7,
			judgeIntentions: 7,
			judgeIntentionsResist: 7,
			memory: 7,
			liftAndCarry: 7,
			liftLimit: 45,
			overheadLimit: 15,
			carryLimit: 30,
			encumbrance: 0,
			armor: 0,
			dodge: 8,
			damageResistance: 4
		});
		expect(d.movement.ground).toEqual({ walk: 10, run: 20, sprint: 2 });
		expect(d.movement.swim).toEqual({ walk: 4, run: 0, sprint: 1 });
		expect(d.movement.fly).toEqual({ walk: 0, run: 0, sprint: 0 });
	});

	it('adds improvements and caps initiative dice', () => {
		const d = computeDerived(
			base({
				improvements: [
					imp('PhysicalLimit', 1),
					imp('MentalLimit', 2),
					imp('SocialLimit', 0.5),
					imp('PhysicalCM', 1),
					imp('StunCM', 2),
					imp('CMOverflow', 1),
					imp('CMThreshold', 1),
					imp('Initiative', 2),
					imp('InitiativeDice', 3),
					imp('InitiativeDiceAdd', 2),
					imp('MatrixInitiative', 1),
					imp('MatrixInitiativeDice', 1),
					imp('MatrixInitiativeDiceAdd', 1),
					imp('Composure', 1),
					imp('JudgeIntentions', 1),
					imp('JudgeIntentionsOffense', 1),
					imp('JudgeIntentionsDefense', 2),
					imp('Memory', 2),
					imp('LiftAndCarry', 1),
					imp('Dodge', 1),
					imp('DamageResistance', 2)
				],
				activeCommlinkDataProcessing: 3
			})
		);
		expect(d).toMatchObject({
			limitPhysical: 6,
			limitMental: 7,
			limitSocial: 7,
			physicalCM: 11,
			stunCM: 12,
			cmOverflow: 6,
			cmThreshold: 4,
			initiativeValue: 10,
			initiativeDice: 5,
			matrixInitiativeDice: 5,
			matrixInitiativeColdValue: 8,
			matrixInitiativeColdDice: 4,
			matrixInitiativeHotValue: 8,
			matrixInitiativeHotDice: 5,
			composure: 8,
			judgeIntentions: 9,
			judgeIntentionsResist: 10,
			memory: 9,
			liftAndCarry: 8,
			dodge: 9,
			damageResistance: 6
		});
	});

	it('applies wound penalties per threshold of damage', () => {
		const d = computeDerived(base({ physicalCMFilled: 4, stunCMFilled: 7, sustainingPenalty: -2 }));
		// -4/3 -> -1 and -7/3 -> -2, truncated like C# integer division.
		expect(d.woundModifier).toBe(-3);
		expect(d.initiativeValue).toBe(5);
		expect(d.composure).toBe(2);
		expect(d.judgeIntentionsResist).toBe(7);
		expect(computeDerived(base({ physicalCMFilled: 50 })).woundModifier).toBe(-3);
	});

	it('handles threshold offsets and ignored penalties', () => {
		const offset = computeDerived(
			base({ improvements: [imp('CMThresholdOffset', 2)], physicalCMFilled: 4 })
		);
		expect(offset.physicalCMThresholdOffset).toBe(2);
		expect(offset.woundModifier).toBe(0);

		const shared = computeDerived(
			base({
				improvements: [imp('CMSharedThresholdOffset', 3)],
				physicalCMFilled: 6,
				stunCMFilled: 4
			})
		);
		// Stun uses 3 - (6 - 3) = 0 of the shared offset; physical uses 3 - (4 - 3) = 2.
		expect(shared.stunCMThresholdOffset).toBe(0);
		expect(shared.physicalCMThresholdOffset).toBe(2);
		expect(shared.woundModifier).toBe(-1 + -1);

		const painless = computeDerived(
			base({
				improvements: [imp('IgnoreCMPenaltyPhysical', 0), imp('CMSharedThresholdOffset', 1)],
				physicalCMFilled: 9,
				stunCMFilled: 4
			})
		);
		expect(painless.physicalCMThresholdOffset).toBe(Number.MAX_SAFE_INTEGER);
		expect(painless.stunCMThresholdOffset).toBe(1);
		expect(painless.woundModifier).toBe(-1);

		const noStun = computeDerived(
			base({ improvements: [imp('IgnoreCMPenaltyStun', 0)], physicalCMFilled: 3, stunCMFilled: 9 })
		);
		expect(noStun.stunCMThresholdOffset).toBe(Number.MAX_SAFE_INTEGER);
		expect(noStun.physicalCMThresholdOffset).toBe(0);
		expect(noStun.woundModifier).toBe(-1);
	});

	it('works out encumbrance and can turn it into a wound modifier', () => {
		const heavy = base({ carriedWeight: 61 });
		expect(computeDerived(heavy).encumbrance).toBe(-3);
		expect(computeDerived(heavy).woundModifier).toBe(0);
		const d = computeDerived({
			...heavy,
			liftCarryHits: 1,
			settings: { doEncumbrancePenaltyWoundModifier: true, encumbrancePenaltyWoundModifier: 2 }
		});
		expect(d.carryLimit).toBe(40);
		expect(d.liftLimit).toBe(60);
		expect(d.overheadLimit).toBe(20);
		expect(d.encumbrance).toBe(-2);
		expect(d.woundModifier).toBe(-4);
		const zero = computeDerived({
			...heavy,
			settings: { encumbranceIntervalExpression: '{STR} - 3' }
		});
		expect(zero.encumbrance).toBeLessThan(-1e20);
	});

	it('uses the home node for an A.I.', () => {
		const ai = base({
			ai: true,
			homeNode: {
				dataProcessing: 6,
				pilot: 7,
				handling: 4,
				body: 8,
				sensor: 3,
				physicalCM: 12,
				matrixCM: 10
			}
		});
		expect(computeDerived(ai)).toMatchObject({
			limitPhysical: 4,
			limitMental: 6,
			// (CHA 3 + pilot 7 + WIL 4 + ESS 6)/3 = 6.67 -> 7
			limitSocial: 7,
			damageResistance: 8,
			physicalCM: 12,
			stunCM: 10,
			cmOverflow: 0,
			matrixInitiativeValue: 11,
			matrixInitiativeDice: 4,
			matrixInitiativeColdValue: 11,
			matrixInitiativeHotDice: 4,
			stunCMThresholdOffset: Number.MAX_SAFE_INTEGER
		});
		const device = computeDerived(base({ ai: true, homeNode: { dataProcessing: 2, matrixCM: 9 } }));
		// No vehicle: core condition monitor from DEP.
		expect(device.physicalCM).toBe(11);
		expect(device.limitPhysical).toBe(0);
		expect(device.damageResistance).toBe(0);
		expect(computeDerived(base({ ai: true })).stunCM).toBe(0);
	});
});

describe('computeEssence', () => {
	it('subtracts implants and penalties', () => {
		const input = base({
			cyberwareEssence: [1.2, 0.3],
			improvements: [
				imp('EssencePenalty', -0.5),
				imp('EssencePenaltyT100', -10),
				imp('EssencePenaltyMAGOnlyT100', -20),
				imp('EssencePenaltyRESOnlyT100', -30),
				imp('EssencePenaltyDEPOnlyT100', -40)
			]
		});
		expect(computeEssence(input)).toBeCloseTo(3.9);
		expect(attributeEssence(input, 'MAG')).toBeCloseTo(3.7);
		expect(attributeEssence(input, 'MAGAdept')).toBeCloseTo(3.7);
		expect(attributeEssence(input, 'RES')).toBeCloseTo(3.6);
		expect(attributeEssence(input, 'DEP')).toBeCloseTo(3.5);
		expect(attributeEssence(input, 'BOD')).toBeCloseTo(3.9);
	});

	it('fixes a cyborg at 0.1', () => {
		const input = base({ improvements: [imp('CyborgEssence', 0)], cyberwareEssence: [2] });
		expect(computeEssence(input)).toBe(0.1);
		expect(attributeEssence(input, 'MAG')).toBe(0.1);
	});

	it('rounds essence up for the social limit', () => {
		// (6 + 4 + ceil(4.1))/3 = 5
		expect(computeDerived(base({ cyberwareEssence: [1.9] })).limitSocial).toBe(5);
	});
});

const armor = (id: string, armorValue: string, totalArmor: number, f: Partial<ArmorInput> = {}) =>
	({ id, name: id, equipped: true, armorValue, totalArmor, ...f }) satisfies ArmorInput;

describe('computeArmor', () => {
	it('takes the best armor plus accessories up to STR', () => {
		const input = base({
			armor: [
				armor('jacket', '12', 12),
				armor('vest', '9', 9),
				armor('helmet', '+2', 2),
				armor('shield', '+6', 6),
				armor('spare', '15', 15, { equipped: false })
			]
		});
		// Accessories add 8, capped at STR 3.
		expect(computeArmor(input).value).toBe(15);
		expect(
			computeArmor({ ...input, settings: { uncappedArmorAccessoryBonuses: true } }).value
		).toBe(20);
	});

	it('uses improvements, keeping those from an armor on that armor', () => {
		const input = base({
			improvements: [
				imp('Armor', 2),
				imp('Armor', 3, { source: 'ArmorMod', sourceName: 'mod1' }),
				imp('FireArmor', 4)
			],
			armor: [armor('vest', '9', 9, { modIds: ['mod1'] }), armor('coat', '11', 11)]
		});
		// Vest: 9 + 2 + 3 = 14; coat: 11 + 2 = 13.
		expect(computeArmor(input)).toMatchObject({ value: 14, fromEquippedArmorImprovements: 3 });
		expect(computeArmor(input, 'FireArmor').value).toBe(18);
		expect(computeArmor(base({ improvements: [imp('Armor', 2)] })).value).toBe(2);
		expect(computeArmor(base(), 'None' as ImprovementType).value).toBe(0);
	});

	it('stacks accessories with no base armor, and custom-fit accessories', () => {
		expect(computeArmor(base({ armor: [armor('helmet', '+2', 2)] })).value).toBe(2);
		const fitted = base(
			{
				armor: [
					armor('jacket', '12', 12),
					armor('sleeves', '4', 4, {
						armorOverrideValue: '+2',
						totalOverrideArmor: 2,
						customFitName: 'jacket'
					})
				]
			},
			{ STR: 6 }
		);
		expect(computeArmor(fitted).value).toBe(14);
	});
});

describe('computeMovement', () => {
	it('lets improvements replace and multiply rates', () => {
		const input = base({
			improvements: [
				imp('WalkSpeed', 3, { improvedName: 'Fly' }),
				imp('RunSpeed', 6, { improvedName: 'Fly' }),
				imp('SprintSpeed', 3, { improvedName: 'Fly' }),
				imp('WalkMultiplier', 1, { improvedName: 'Ground' }),
				imp('RunMultiplierPercent', 50, { improvedName: 'Ground' }),
				imp('SprintBonus', 100, { improvedName: 'Ground' }),
				imp('SprintBonusPercent', 50, { improvedName: 'Ground' }),
				imp('WalkMultiplierPercent', 10, { improvedName: 'Swim' })
			]
		});
		expect(computeMovement(input, 'Fly')).toEqual({ walk: 15, run: 30, sprint: 3 });
		expect(computeMovement(input, 'Ground')).toEqual({ walk: 15, run: 30, sprint: 4.5 });
		expect(computeMovement(input, 'Swim')).toEqual({ walk: 4.4, run: 0, sprint: 1 });
	});

	it('uses cyberleg agility when set', () => {
		const input = base({
			cyberlegs: { agi: 8, slots: 2 },
			agiNatural: 4,
			settings: { cyberlegMovement: true }
		});
		expect(computeMovement(input, 'Ground').walk).toBe(16);
		expect(computeMovement({ ...input, cyberlegs: { agi: 8, slots: 1 } }, 'Ground').walk).toBe(8);
		expect(computeMovement(base({ movement: undefined }), 'Ground').walk).toBe(0);
		expect(
			computeMovement(base({ movement: { walk: 'x', run: '', sprint: '' } }), 'Ground').walk
		).toBe(0);
	});
});

describe.skipIf(!haveCharacters)('derived values for the sample characters', () => {
	it('produces plausible values for every character', () => {
		const rows: string[] = [];
		for (const file of characterFiles()) {
			const ch = loadCharacter(file);
			const attrs = new Map(savedAttributes(ch).map((a) => [a.abbrev, a]));
			const total = (a: string) => attrs.get(a)?.totalValue ?? 0;
			const savedEss = Number(characterText(ch, 'totaless') ?? '6');
			const essMax = attrs.get('ESS')?.metatypeMax ?? 6;
			const d = computeDerived({
				improvements: savedImprovements(ch),
				created: characterText(ch, 'created') === 'True',
				attributeTotal: total,
				essenceMaximum: essMax,
				// Implant essence comes with the cyberware work; use the saved total for now.
				cyberwareEssence: [essMax - savedEss],
				ai: (characterText(ch, 'metatype') ?? '').startsWith('A.I.')
			});
			if (!d.physicalCM) continue;
			expect(d.limitPhysical, file).toBeGreaterThanOrEqual(1);
			expect(d.limitMental, file).toBeGreaterThanOrEqual(1);
			expect(d.initiativeDice, file).toBeGreaterThanOrEqual(1);
			expect(d.initiativeDice, file).toBeLessThanOrEqual(5);
			expect(d.physicalCM, file).toBeGreaterThanOrEqual(8);
			rows.push(
				`${file}: P${d.limitPhysical} M${d.limitMental} S${d.limitSocial} CM${d.physicalCM}/${d.stunCM} I${d.initiativeValue}+${d.initiativeDice}d6`
			);
		}
		expect(rows.length).toBeGreaterThan(20);
		if (process.env.SHOW_DERIVED) console.log(rows.join('\n'));
	});
});

describe('armorEncumbrance (SR5 p. 169)', () => {
	const piece = (name: string, armor: string, more: Partial<ArmorInput> = {}): ArmorInput => ({
		id: name,
		name,
		equipped: true,
		armorValue: armor,
		totalArmor: Number(armor),
		...more
	});
	const jacket = piece('Armor Jacket', '12');
	const shield = piece('Ballistic Shield', '+6');
	const helmet = piece('Helmet', '+2');

	it('takes 1 off for every 2 full points of add-on armor above Strength', () => {
		const at = (strength: number) => armorEncumbrance([jacket, shield, helmet], strength);
		expect([8, 7, 6, 5, 4, 3, 2].map(at)).toEqual([0, 0, -1, -1, -2, -2, -3]);
	});

	it('counts what is worn and what weighs on the wearer', () => {
		expect(armorEncumbrance([], 1)).toBe(0);
		expect(armorEncumbrance([jacket], 1)).toBe(0);
		expect(armorEncumbrance([jacket, shield, { ...helmet, equipped: false }], 2)).toBe(-2);
		expect(armorEncumbrance([jacket, shield, { ...helmet, encumbers: false }], 2)).toBe(-2);
		expect(armorEncumbrance([jacket, { ...shield, encumbers: false }], 1)).toBe(0);
		const light = { ...shield, encumbers: false };
		expect(armorEncumbrance([{ ...jacket, encumbers: false }, light], 1)).toBe(0);
		// A mod that does not encumber is armor all the same.
		expect(armorEncumbrance([jacket, { ...shield, totalArmor: 9, encumberingArmor: 6 }], 2)).toBe(
			-2
		);
	});

	it('counts add-on armor worn without any other', () => {
		expect(armorEncumbrance([shield], 2)).toBe(-2);
		expect(armorEncumbrance([shield, helmet], 2)).toBe(-3);
		expect(armorEncumbrance([shield, { ...helmet, encumbers: false }], 2)).toBe(-2);
	});

	it('counts a coat over the suit it is fitted to', () => {
		const suit = (armor: string) => piece('Suit', armor);
		const coat = (more: Partial<ArmorInput> = {}) =>
			piece('Coat', '10', {
				armorOverrideValue: '+4',
				totalOverrideArmor: 4,
				customFitName: 'Suit',
				...more
			});
		expect(armorEncumbrance([suit('9'), coat()], 2)).toBe(-1);
		expect(armorEncumbrance([suit('9'), coat({ encumberingOverrideArmor: 6 })], 2)).toBe(-2);
		expect(armorEncumbrance([suit('9'), coat({ encumbers: false })], 2)).toBe(0);
		// Not over another suit, nor without a fit.
		expect(armorEncumbrance([suit('9'), coat({ customFitName: 'Vest' })], 2)).toBe(0);
		expect(armorEncumbrance([suit('9'), coat({ customFitName: undefined })], 2)).toBe(0);
	});

	it('goes by the armor that protects best, and the lighter of two that protect the same', () => {
		const suit = piece('Suit', '9');
		const coat = (armor: string) =>
			piece('Coat', armor, {
				armorOverrideValue: '+4',
				totalOverrideArmor: 4,
				customFitName: 'Suit'
			});
		// The suit and up to STR 2 of the coat give 11.
		expect(armorEncumbrance([suit, coat('10')], 2)).toBe(-1);
		expect(armorEncumbrance([suit, coat('11')], 2)).toBe(0);
		expect(armorEncumbrance([coat('11'), suit], 2)).toBe(0);
		// 13 without the cap.
		expect(armorEncumbrance([coat('11'), suit], 2, true)).toBe(-1);
		expect(armorEncumbrance([coat('14'), suit], 2, true)).toBe(0);
	});
});
