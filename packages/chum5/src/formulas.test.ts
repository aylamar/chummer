// SPDX-License-Identifier: GPL-3.0-or-later
// The formulas behind the sheet's numbers, for every sample character: the lines of each add up to
// the number the sheet shows, and nothing is left over that has no name.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compileRuleset } from '@chummer/data';
import {
	buildSheet,
	collectImprovements,
	type Formula,
	type FormulaKey,
	type MatrixFormulaKey,
	type Sheet,
	type VehicleFormulaKey
} from '@chummer/engine';
import { describe, expect, it } from 'vitest';
import { importChum5 } from './import.ts';
import { RulesIndex } from './link.ts';

const ROOT = resolve(import.meta.dirname, '../../../.fixtures');
const CHARACTERS = join(ROOT, 'characters');
const DATA = join(ROOT, 'data');
const have = existsSync(CHARACTERS) && existsSync(DATA);

/** Each value of the sheet with a formula, and the numbers it must come to. */
const shown = (s: Sheet): Partial<Record<FormulaKey, (number | undefined)[]>> => {
	const d = s.derived;
	return {
		essence: [Math.round(d.essence * 1e6) / 1e6],
		armor: [d.armor],
		limitPhysical: [d.limitPhysical],
		limitMental: [d.limitMental],
		limitSocial: [d.limitSocial],
		limitAstral: [d.limitAstral],
		physicalCM: [d.physicalCM],
		stunCM: [d.stunCM],
		woundModifier: [d.woundModifier],
		initiative: [d.initiativeValue, d.initiativeDice],
		astralInitiative: [d.astralInitiativeValue, d.astralInitiativeDice],
		matrixInitiative: [d.matrixInitiativeValue, d.matrixInitiativeDice],
		matrixInitiativeCold: [d.matrixInitiativeColdValue, d.matrixInitiativeColdDice],
		matrixInitiativeHot: [d.matrixInitiativeHotValue, d.matrixInitiativeHotDice],
		composure: [d.composure],
		judgeIntentions: [d.judgeIntentions],
		memory: [d.memory],
		liftAndCarry: [d.liftAndCarry],
		dodge: [d.dodge],
		damageResistance: [d.damageResistance],
		movement: [d.movement.ground.walk, d.movement.ground.run],
		streetCred: [s.streetCred],
		notoriety: [s.notoriety],
		publicAwareness: [s.publicAwareness],
		...(s.magic?.drainPool === undefined ? {} : { drain: [s.magic.drainPool] }),
		...(s.magic?.powerPoints ? { powerPoints: [s.magic.powerPoints.available] } : {})
	};
};

const sum = (parts: { value: number }[]) => parts.reduce((n, p) => n + p.value, 0);

describe.skipIf(!have)('formulas of the sample characters', () => {
	const base: Record<string, string> = {};
	if (have)
		for (const f of readdirSync(DATA))
			if (f.endsWith('.xml')) base[f] = readFileSync(join(DATA, f), 'utf8');
	const rules = have ? new RulesIndex(compileRuleset({ base }).bundle) : undefined!;
	const files = have ? readdirSync(CHARACTERS).filter((f) => f.endsWith('.chum5')) : [];

	it.each(files)('add up for %s', (file) => {
		let n = 0;
		const { character, savedImprovements } = importChum5(
			new Uint8Array(readFileSync(join(CHARACTERS, file))),
			{ rules, newId: () => `f-${++n}` }
		);
		// Hurt, so that wounds count too.
		character.condition = { ...character.condition, physical: 4 };
		const collected = collectImprovements(character, rules).improvements;
		for (const improvements of [collected, savedImprovements]) {
			const sheet = buildSheet(character, { rules, improvements });
			const check = (what: string, f: Formula | undefined, total: number) => {
				expect(f, what).toBeDefined();
				expect(sum(f!.parts), `${what} ${JSON.stringify(f)}`).toBeCloseTo(total, 5);
				// What has no name of its own is less than a whole point.
				const rounding = f!.parts.filter((p) => p.label === 'Rounding');
				for (const p of rounding)
					expect(Math.abs(p.value), `${what} ${JSON.stringify(f)}`).toBeLessThan(1);
			};
			for (const [key, totals] of Object.entries(shown(sheet))) {
				const list = sheet.formulas[key as FormulaKey];
				expect(list?.length, key).toBe(totals.length);
				totals.forEach((t, i) => check(key, list![i], t!));
			}
			for (const a of [...sheet.attributes, ...sheet.specialAttributes])
				check(a.abbrev, a.formula, a.totalValue);
			for (const a of sheet.armor) check(a.name, a.formula, a.rating);
			for (const s of [...sheet.skills, ...sheet.knowledgeSkills])
				if (!s.native) check(s.name, { parts: s.breakdown, total: s.pool }, s.pool);
			for (const s of [...(sheet.magic?.spells ?? []), ...(sheet.magic?.complexForms ?? [])])
				check(s.name, { parts: s.breakdown, total: s.pool }, s.pool);
			for (const w of [...sheet.weapons, ...sheet.vehicles.flatMap((v) => v.weapons)]) {
				if (w.pool > 0) check(w.name, { parts: w.breakdown, total: w.pool }, w.pool);
				const { damage, ap, accuracy, rc } = w.formulas;
				if (damage) check(`${w.name} DV`, damage, parseInt(w.damage, 10));
				if (ap) check(`${w.name} AP`, ap, w.ap === '-' ? 0 : Number(w.ap));
				if (accuracy) check(`${w.name} Acc`, accuracy, Number(w.accuracy));
				// "5 (6)": the 6 counts what is only there once deployed.
				if (rc) check(`${w.name} RC`, rc, Number(/\((-?\d+)\)/.exec(w.rc)?.[1] ?? w.rc));
			}
			// What has no formula is as its record lists it.
			for (const v of sheet.vehicles)
				for (const [key, list] of Object.entries(v.formulas)) {
					const totals = String(v[key as VehicleFormulaKey])
						.split('/')
						.map(Number);
					expect(list.length, `${v.name} ${key}`).toBe(totals.length);
					totals.forEach((t, i) => check(`${v.name} ${key}`, list[i], t));
				}
			for (const d of sheet.matrixDevices)
				for (const [key, list] of Object.entries(d.formulas))
					check(`${d.name} ${key}`, list[0], d[key as MatrixFormulaKey]);
			for (const w of sheet.cyberware) if (w.formula) check(w.name, w.formula, w.essence);
			for (const l of sheet.lifestyles) if (l.formula) check(l.name, l.formula, l.cost);
		}
	});
});
