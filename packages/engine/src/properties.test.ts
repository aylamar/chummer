// SPDX-License-Identifier: GPL-3.0-or-later
// Property tests over random characters built from the rules data (test-utils/random-character):
// whatever a player builds, the engine must not throw, must give finite numbers, must give the
// same answer twice, must keep a document through JSON and the schema, and in career mode every
// undoable expense must put the character back as it was.
import { RulesIndex } from '@chummer/data';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { checkBuild } from './build.ts';
import {
	applyCareerCommand,
	startCareer,
	startingNuyenDice,
	type CareerCommand
} from './career.ts';
import { parseCharacter, type Character } from './character.ts';
import { collectImprovements } from './collect.ts';
import { applyCommand } from './commands.ts';
import { buildSheet } from './sheet.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';
import { prng, randomCharacter } from './test-utils/random-character.ts';

const RUNS = Number(process.env.PROPERTY_RUNS ?? 25);

/** The document with attributes left at zero dropped: an absent attribute is the same as 0/0. */
const same = (doc: Character): Character => ({
	...doc,
	attributes: Object.fromEntries(
		Object.entries(doc.attributes).filter(([, a]) => a && (a.base || a.karma))
	)
});
const seed = fc.integer({ min: 1, max: 2 ** 31 - 1 });

describe.skipIf(!haveCharacters)('random characters', () => {
	const rules = new RulesIndex(dataBundle());
	const sheetOf = (doc: Character) => {
		const { improvements } = collectImprovements(doc, rules);
		const sheet = buildSheet(doc, { rules, improvements });
		return { improvements, sheet, build: checkBuild(doc, { rules, improvements, sheet }) };
	};

	it('build sheets and checks with finite numbers', () => {
		fc.assert(
			fc.property(seed, (s) => {
				const { doc } = randomCharacter(s, rules);
				const { sheet, build } = sheetOf(doc);
				const finite = (what: string, n: number) =>
					expect(Number.isFinite(n), `${what} is ${n} (seed ${s})`).toBe(true);
				finite('essence', sheet.essence);
				for (const [k, v] of Object.entries(sheet.derived)) if (typeof v === 'number') finite(k, v);
				for (const a of [...sheet.attributes, ...sheet.specialAttributes])
					finite(a.abbrev, a.totalValue);
				for (const sk of [...sheet.skills, ...sheet.knowledgeSkills]) finite(sk.name, sk.pool);
				for (const w of sheet.weapons) finite(w.name, w.pool);
				for (const p of Object.values(build.pools)) {
					if (!p) continue;
					finite(`${p.label} used`, p.used);
					finite(`${p.label} available`, p.available);
				}
				for (const k of build.karmaSpent) finite(k.label, k.karma);
			}),
			{ numRuns: RUNS }
		);
	});

	it('are built the same way from the same seed, and give the same sheet twice', () => {
		fc.assert(
			fc.property(seed, (s) => {
				const a = randomCharacter(s, rules).doc;
				const b = randomCharacter(s, rules).doc;
				expect(b).toEqual(a);
				expect(sheetOf(a).sheet).toEqual(sheetOf(a).sheet);
			}),
			{ numRuns: Math.ceil(RUNS / 2) }
		);
	});

	it('survive JSON and the schema unchanged', () => {
		fc.assert(
			fc.property(seed, (s) => {
				const { doc } = randomCharacter(s, rules);
				const again = parseCharacter(JSON.parse(JSON.stringify(doc)));
				expect(again).toEqual(doc);
				expect(sheetOf(again).build.pools).toEqual(sheetOf(doc).build.pools);
			}),
			{ numRuns: RUNS }
		);
	});

	it('come back as they were when an added item is removed', () => {
		fc.assert(
			fc.property(seed, (s) => {
				const { doc } = randomCharacter(s, rules);
				const r = prng(s);
				let n = 0;
				const ctx = { rules, newId: () => `extra-${++n}` };
				const gear = rules.bundle.files['gear.xml']!.gears!.filter((g) => g.id);
				const rec = r.pick(gear)!;
				let added: Character;
				try {
					added = applyCommand(
						doc,
						{ type: 'addItem', kind: 'gear', name: rec.name, sourceId: rec.id.toLowerCase() },
						ctx
					);
				} catch {
					return;
				}
				const item = added.gear.find((g) => !doc.gear.some((x) => x.id === g.id));
				if (!item) return;
				const removed = applyCommand(added, { type: 'removeItem', kind: 'gear', id: item.id }, ctx);
				expect(removed).toEqual(doc);
			}),
			{ numRuns: RUNS }
		);
	});

	it('undo every karma expense in career mode back to the same character', () => {
		fc.assert(
			fc.property(seed, (s) => {
				const { doc } = randomCharacter(s, rules);
				let n = 0;
				const ctx = { rules, newId: () => `career-${++n}`, now: () => '2026-01-01' };
				const { build } = sheetOf(doc);
				const dice = startingNuyenDice(doc, rules);
				let career = startCareer({ ...doc, created: true }, build, {
					...ctx,
					startingNuyen: dice ? { lifestyleId: dice.lifestyleId, roll: dice.dice } : undefined
				});
				career = applyCareerCommand(
					career,
					{ type: 'addExpense', kind: 'Karma', amount: 500, reason: 'Run' },
					ctx
				);
				const r = prng(s ^ 0x5bd1e995);
				const skill = r.pick(career.skills.filter((x) => x.base + x.karma > 0));
				const cmds: CareerCommand[] = [
					{ type: 'improveAttribute', abbrev: r.pick(['BOD', 'AGI', 'LOG', 'WIL'] as const)! },
					...(skill ? [{ type: 'improveSkill' as const, name: skill.name }] : [])
				];
				for (const cmd of cmds) {
					let after: Character;
					try {
						after = applyCareerCommand(career, cmd, ctx);
					} catch {
						continue;
					}
					const undone = applyCareerCommand(
						after,
						{ type: 'undoExpense', index: after.expenses.length - 1 },
						ctx
					);
					expect(same(undone), `${cmd.type} (seed ${s})`).toEqual(same(career));
				}
			}),
			{ numRuns: RUNS }
		);
	});
});
