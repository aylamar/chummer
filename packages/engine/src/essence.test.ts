// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import type { XmlNodeJson } from '@chummer/data';
import {
	ESSENCE_ANTIHOLE_ID,
	ESSENCE_HOLE_ID,
	roundAwayFromZero,
	wareEssence,
	wareEssenceFormula,
	type WareEssence
} from './essence.ts';
import { computeEssence } from './derived.ts';
import { improvement, type Improvement } from './improvement.ts';
import type { ImprovementType } from './improvement-types.ts';
import {
	characterFiles,
	characterText,
	dataBundle,
	haveCharacters,
	loadCharacter,
	savedAttributes,
	savedImprovements
} from './test-utils/chum5.ts';

const imp = (type: string, value: number, extra: Partial<Improvement> = {}): Improvement =>
	improvement({
		type: type as ImprovementType,
		value,
		source: 'Quality',
		sourceName: 'x',
		...extra
	});
const ware = (w: Partial<WareEssence>): WareEssence => ({
	sourceId: '',
	ess: '0.2',
	rating: 0,
	kind: 'Cyberware',
	gradeEssence: 1,
	...w
});

describe('roundAwayFromZero', () => {
	it('rounds halves away from zero without binary noise', () => {
		expect(roundAwayFromZero(0.125, 2)).toBe(0.13);
		expect(roundAwayFromZero(-0.125, 2)).toBe(-0.13);
		expect(roundAwayFromZero(0.35 * 0.9, 2)).toBe(0.32);
		expect(roundAwayFromZero(1.005, 2)).toBe(1.01);
	});
});

describe('wareEssence', () => {
	const ctx = { improvements: [] };
	it('evaluates rating expressions and fixed values', () => {
		expect(wareEssence(ware({ ess: 'Rating * 0.1', rating: 3 }), ctx)).toBe(0.3);
		expect(wareEssence(ware({ ess: 'FixedValues(2,3,5)', rating: 2 }), ctx)).toBe(3);
		expect(wareEssence(ware({ ess: '{BOD} * 0.1' }), { ...ctx, attributeTotal: () => 4 })).toBe(
			0.4
		);
		expect(wareEssence(ware({ ess: 'nonsense(' }), ctx)).toBe(0);
	});
	it('applies grade, suite and discounts', () => {
		expect(wareEssence(ware({ ess: '0.5', gradeEssence: 0.8 }), ctx)).toBe(0.4);
		expect(wareEssence(ware({ ess: '1', gradeEssence: 0.8, suite: true }), ctx)).toBe(0.7);
		expect(wareEssence(ware({ ess: '1', essenceDiscount: 10 }), ctx)).toBe(0.9);
	});
	it('handles essence holes', () => {
		expect(wareEssence(ware({ sourceId: ESSENCE_HOLE_ID, rating: 37 }), ctx)).toBe(0.37);
		expect(wareEssence(ware({ sourceId: ESSENCE_ANTIHOLE_ID, rating: 10 }), ctx)).toBe(-0.1);
	});
	it('applies essence cost improvements unless the grade is forced to None', () => {
		const c = {
			improvements: [imp('CyberwareEssCost', 90), imp('CyberwareTotalEssMultiplier', 50)]
		};
		expect(wareEssence(ware({ ess: '1' }), c)).toBe(0.45);
		expect(wareEssence(ware({ ess: '1', forceGrade: 'None' }), c)).toBe(1);
		const b = {
			improvements: [imp('BiowareEssCostNonRetroactive', 80), imp('BasicBiowareEssCost', 90)]
		};
		expect(wareEssence(ware({ ess: '1', kind: 'Bioware', category: 'Basic' }), b)).toBe(0.7);
		expect(wareEssence(ware({ ess: '1', kind: 'Bioware' }), { ...b, created: true })).toBe(1);
		const g = { improvements: [imp('GenetechEssMultiplier', 50)] };
		expect(wareEssence(ware({ ess: '1', kind: 'Bioware', geneware: true }), g)).toBe(0.5);
	});
	it('applies the post-modifier expression and rounding settings', () => {
		const s = { improvements: [], settings: { essenceModifierPostExpression: '{Modifier} * 2' } };
		expect(wareEssence(ware({ ess: '0.1' }), s)).toBe(0.2);
		const r = { improvements: [], settings: { dontRoundEssenceInternally: true } };
		expect(wareEssence(ware({ ess: '0.125' }), r)).toBe(0.125);
		expect(wareEssence(ware({ ess: '0.125' }), ctx)).toBe(0.13);
	});
	it('adds children that add to the parent, at the parent grade', () => {
		const w = ware({
			ess: '1',
			gradeEssence: 0.5,
			children: [
				ware({ ess: '0.2', addToParentEss: true }),
				ware({ ess: '0.4' }),
				ware({ ess: '0.2', addToParentEss: true, prototypeTranshuman: true })
			]
		});
		expect(wareEssence(w, ctx)).toBe(0.7);
		const proto = { improvements: [imp('PrototypeTranshuman', 1)] };
		expect(wareEssence(w, proto)).toBe(0.6);
		expect(wareEssence(ware({ ess: '1', prototypeTranshuman: true }), proto)).toBe(0);
	});
});

const text = characterText;
const num = (n: XmlNodeJson, k: string, d = 0) => {
	const v = Number(text(n, k));
	return Number.isFinite(v) ? v : d;
};
const isTrue = (n: XmlNodeJson, k: string) => text(n, k)?.toLowerCase() === 'true';

describe.skipIf(!haveCharacters)('essence matches Chummer for the sample characters', () => {
	it('matches the saved total essence of every character', () => {
		const bundle = dataBundle();
		const grades = (file: string) =>
			new Map((bundle.files[file]?.grades ?? []).map((g) => [g.name, num(g.node, 'ess', 1)]));
		const cyberGrades = grades('cyberware.xml');
		const bioGrades = grades('bioware.xml');
		const toWare = (n: XmlNodeJson): WareEssence => {
			const kind = text(n, 'improvementsource') === 'Bioware' ? 'Bioware' : 'Cyberware';
			const grade = text(n, 'grade') ?? 'Standard';
			return {
				sourceId: text(n, 'sourceid') ?? '',
				ess: text(n, 'ess') ?? '0',
				rating: num(n, 'rating'),
				minRating: num(n, 'minrating'),
				kind,
				category: text(n, 'category'),
				gradeEssence: (kind === 'Bioware' ? bioGrades : cyberGrades).get(grade) ?? 1,
				suite: isTrue(n, 'suite'),
				essenceDiscount: num(n, 'essdiscount'),
				forceGrade: text(n, 'forcegrade'),
				geneware: isTrue(n, 'isgeneware'),
				addToParentEss: isTrue(n, 'addtoparentess'),
				prototypeTranshuman: isTrue(n, 'prototypetranshuman'),
				extraAdditiveMultiplier: num(n, 'extraessadditivemultiplier'),
				extraMultiplicativeMultiplier: num(n, 'extraessmultiplicativemultiplier', 1),
				children: (n.c?.find((c) => c.n === 'children')?.c ?? []).map(toWare)
			};
		};
		const rows: string[] = [];
		let matched = 0;
		const files = characterFiles();
		for (const file of files) {
			const ch = loadCharacter(file);
			const improvements = savedImprovements(ch);
			const created = text(ch, 'created')?.toLowerCase() === 'true';
			// Fuzzy's saved total (1.745) was computed without internal rounding; with the default
			// rounding it would be 1.74. Every other character uses the default.
			const dontRoundEssenceInternally = file === 'Fuzzy-chargen.chum5';
			const ctx = { improvements, created, settings: { dontRoundEssenceInternally } };
			const essMax = savedAttributes(ch).find((a) => a.abbrev === 'ESS')?.metatypeMax ?? 6;
			const wares = (ch.c?.find((c) => c.n === 'cyberwares')?.c ?? []).map(toWare);
			const ess = computeEssence({
				improvements,
				created,
				essenceMaximum: essMax,
				cyberwareEssence: wares.map((w) => wareEssence(w, ctx))
			});
			const saved = num(ch, 'totaless');
			if (Math.abs(ess - saved) < 0.005) matched++;
			else rows.push(`${file}: engine ${ess.toFixed(3)}, Chummer ${saved}`);
		}
		expect(rows).toEqual([]);
		expect(matched).toBe(files.length);
	});
});

describe('wareEssenceFormula', () => {
	const lines = (w: Partial<WareEssence>, improvements: Improvement[] = [], settings = {}) => {
		const ctx = { improvements, settings, nameOf: (i: Improvement) => i.sourceName };
		const f = wareEssenceFormula(ware(w), ctx);
		if (f) expect(f.total).toBeCloseTo(wareEssence(ware(w), ctx), 6);
		return f && `${f.parts.map((p) => `${p.label} ${p.value}`).join(' | ')} = ${f.total}`;
	};

	it('has none for what costs as much as listed', () => {
		expect(lines({ ess: '0.2' })).toBeUndefined();
	});
	it('names the rating, the grade and what changes the cost', () => {
		expect(lines({ ess: 'Rating * 0.1', rating: 3 })).toBe('Rating 3 × 0.1 0.3 = 0.3');
		expect(lines({ ess: 'FixedValues(2,3,5)', rating: 2 })).toBe('Rating 2 3 = 3');
		expect(lines({ ess: '1', grade: 'Alphaware', gradeEssence: 0.8, suite: true })).toBe(
			'As listed 1 | Alphaware grade, -20% -0.2 | Suite, -10% -0.1 = 0.7'
		);
		expect(
			lines({ ess: '1', essenceDiscount: 10 }, [
				imp('CyberwareEssCost', 90, { sourceName: 'Biocompatability' }),
				imp('CyberwareTotalEssMultiplier', 50, { sourceName: 'Half' })
			])
		).toBe(
			'As listed 1 | Biocompatability, -10% -0.1 | Discount, -10% -0.09 | Half, -50% -0.405 | Rounding 0.005 = 0.41'
		);
	});
	it('stops at 0, and follows the setting for the modifier', () => {
		expect(lines({ ess: '1' }, [imp('CyberwareEssCost', -50)])).toBe(
			'As listed 1 | x, -150% -1.5 | Never below 0 0.5 = 0'
		);
		expect(lines({ ess: '1' }, [], { essenceModifierPostExpression: '{Modifier} * 2' })).toBe(
			'As listed 1 | Rule for essence modifiers 1 = 2'
		);
	});
	it('adds parts, and takes prototype transhuman ware off again', () => {
		const child = ware({ ess: '0.3', name: 'Part', addToParentEss: true });
		expect(lines({ ess: '1', children: [child, ware({ ess: '9' })] })).toBe(
			'As listed 1 | Part 0.3 = 1.3'
		);
		expect(lines({ ess: '1', prototypeTranshuman: true }, [imp('PrototypeTranshuman', 1)])).toBe(
			'As listed 1 | Prototype Transhuman -1 = 0'
		);
	});
	it('names an essence hole', () => {
		expect(
			wareEssence(ware({ sourceId: ESSENCE_HOLE_ID, rating: 37 }), { improvements: [] }, [])
		).toBe(0.37);
	});
});
