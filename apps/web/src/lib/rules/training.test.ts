// SPDX-License-Identifier: GPL-3.0-or-later
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compileRuleset, RulesIndex } from '@chummer/data';
import { applyCareerCommands, balances, newCharacter } from '@chummer/engine';
import { describe, expect, it } from 'vitest';
import {
	asksFor,
	dayRanges,
	finishTraining,
	isTeachable,
	isTrainable,
	pastLimit,
	planTraining,
	raiseOf,
	testedDays,
	testOf,
	train,
	trainingEnds,
	trainingCommand,
	type TrainingCommand,
	type TrainingItem,
	type TrainingMode
} from './training.ts';

const body: TrainingCommand = { type: 'improveAttribute', abbrev: 'BOD' };
let n = 0;
const item = (o: Partial<TrainingItem>): TrainingItem => ({
	id: `t${++n}`,
	command: { type: 'learnSpell', name: `Spell ${n}` },
	name: 'Something',
	karma: 5,
	days: 10,
	done: 0,
	paused: false,
	delayed: false,
	...o
});

describe('time in training', () => {
	const days = (items: TrainingItem[], mode: TrainingMode, busy: string[] = [], out = false) =>
		train({ training: items, busy }, '2077-05-01', '2077-05-15', mode, out).training.map(
			(t) => t.done
		);

	it('does one thing after the other, or several at once', () => {
		const list = [item({ days: 10 }), item({ days: 10 }), item({ days: 10 })];
		expect(days(list, 'one')).toEqual([10, 4, 0]);
		expect(days(list, 'several')).toEqual([10, 10, 10]);
		// What was started goes on when the GM turns training time off.
		expect(days(list, 'off')).toEqual([10, 4, 0]);
	});

	it('does the steps of one thing in order, also with several at once', () => {
		const list = [
			item({ command: body, days: 10 }),
			item({ command: body, days: 12 }),
			item({ command: { type: 'initiate' }, days: 14 }),
			item({ command: { type: 'initiate' }, days: 14 })
		];
		expect(days(list, 'several')).toEqual([10, 4, 14, 0]);
	});

	it('knows the day each one ends, as counting day by day does', () => {
		const list = [
			item({ command: body, days: 3 }),
			item({ paused: true }),
			item({ command: body, days: 4, done: 1 }),
			item({ days: null }),
			item({ days: 5 }),
			item({ days: 2, done: 2 })
		];
		const busy = ['2077-04-30', '2077-05-02', '2077-05-05', '2077-05-06', '2077-05-20'];
		for (const mode of ['one', 'several', 'off'] as const) {
			const counted = new Map<string, string>();
			for (let day = 2; day < 30; day++) {
				const to = `2077-05-${String(day).padStart(2, '0')}`;
				const after = train({ training: list, busy }, '2077-05-01', to, mode).training;
				after.forEach((t, i) => {
					if (t.done === t.days && list[i].done !== t.days && !counted.has(t.id))
						counted.set(t.id, to);
				});
			}
			expect(counted.size).toBe(3);
			expect(trainingEnds({ training: list, busy }, '2077-05-01', mode)).toEqual(counted);
		}
	});

	it('skips paused ones, those without a time, and busy days', () => {
		const list = [item({ paused: true }), item({ days: null }), item({ days: 30 })];
		expect(days(list, 'one')).toEqual([0, 0, 14]);
		expect(days(list, 'one', ['2077-05-01', '2077-05-02', '2077-05-15', '2077-05-16'])).toEqual([
			0, 0, 12
		]);
		expect(days(list, 'one', [], true)).toEqual([0, 0, 0]);
	});

	it('forgets busy days that have passed, and does nothing when no day did', () => {
		const state = { training: [item({})], busy: ['2077-05-02', '2077-05-20'] };
		expect(train(state, '2077-05-01', '2077-05-15', 'one').busy).toEqual(['2077-05-20']);
		expect(train(state, '2077-05-01', '2077-05-15', 'one', true).busy).toEqual(['2077-05-20']);
		expect(train(state, '2077-05-15', '2077-05-01', 'one')).toEqual(state);
	});

	it('shows days as ranges', () => {
		expect(dayRanges(['2077-05-31', '2077-06-01', '2077-05-30', '2077-06-05'])).toEqual([
			{ from: '2077-05-30', to: '2077-06-01' },
			{ from: '2077-06-05', to: '2077-06-05' }
		]);
	});
});

it('raises Edge without training', () => {
	expect(isTrainable({ type: 'improveAttribute', abbrev: 'EDG' })).toBe(false);
	expect(isTrainable(body)).toBe(true);
	// Only the attribute, not anything else that names it.
	expect(isTrainable({ type: 'learnSpell', name: 'x', abbrev: 'EDG' } as TrainingCommand)).toBe(
		true
	);
	expect(() => trainingCommand({ type: 'improveAttribute', abbrev: 'EDG' })).toThrow(
		'does not take training'
	);
});

it('takes the time of spells, complex forms and initiation from a test', () => {
	const kind = (command: TrainingCommand, name = 'x') => testOf({ command, name });
	expect(kind({ type: 'learnSpell', name: 'Fireball' })).toBe('learn');
	expect(kind({ type: 'learnComplexForm', name: 'Cleaner' })).toBe('learn');
	expect(kind({ type: 'initiate' }, 'Initiation grade 2')).toBe('initiate');
	expect(kind({ type: 'initiate' }, 'Submersion grade 1')).toBeNull();
	expect(kind(body)).toBeNull();
	expect(kind({ type: 'learnSpell', name: 'Initiation grade 1' }, 'Initiation grade 1')).toBe(
		'learn'
	);
	expect(kind(body, 'Initiation grade 1')).toBeNull();
	const free = { qualities: [] };
	expect([1, 3, 5, 20].map((hits) => testedDays(free, 'learn', hits))).toEqual([12, 4, 3, 1]);
	expect([1, 2].map((rolls) => testedDays(free, 'initiate', rolls))).toEqual([30, 60]);
});

it('limits how far one downtime raises each thing', () => {
	const pistols: TrainingCommand = { type: 'improveSkill', name: 'Pistols' };
	const group: TrainingCommand = { type: 'improveSkillGroup', name: 'Firearms' };
	const times = (n: number, cmd: TrainingCommand) =>
		Array.from({ length: n }, (_, i) => raiseOf(`${i}`, cmd)).flat();
	expect(pastLimit(times(1, body), body)).toBeNull();
	expect(pastLimit(times(2, body), body)).toMatch('raise an attribute by 2 at most');
	expect(pastLimit(times(2, body), { ...body, abbrev: 'AGI' })).toBeNull();
	expect(pastLimit(times(2, pistols), pistols)).toBeNull();
	expect(pastLimit(times(3, pistols), pistols)).toMatch('raise a skill by 3 at most');
	expect(pastLimit(times(1, group), group)).toMatch('raise a skill group by 1 at most');
	expect(pastLimit([], group)).toBeNull();
	const gangs: TrainingCommand = { type: 'improveKnowledgeSkill', id: 'k' };
	expect(pastLimit(times(2, gangs), gangs)).toBeNull();
	expect(pastLimit(times(3, gangs), gangs)).toMatch('raise a skill by 3 at most');
	const spell: TrainingCommand = { type: 'learnSpell', name: 'Fireball' };
	expect(raiseOf('x', spell)).toEqual([]);
	expect(pastLimit(times(5, body), spell)).toBeNull();
});

it('takes only the commands and fields that training knows', () => {
	expect(
		trainingCommand({ type: 'learnMetamagic', name: 'Centering', parentId: 'g', art: true, x: 1 })
	).toEqual({ type: 'learnMetamagic', name: 'Centering', parentId: 'g', art: true });
	for (const bad of [null, 'x', {}, { type: 'buy' }, { type: 'toString' }])
		expect(() => trainingCommand(bad)).toThrow('does not take training');
});

const dataDir = resolve(import.meta.dirname, '../../../../../.fixtures/data');
describe.skipIf(!existsSync(dataDir))('training with real data (needs pnpm fixtures)', () => {
	const base: Record<string, string> = {};
	for (const f of readdirSync(dataDir))
		if (f.endsWith('.xml')) base[f] = readFileSync(join(dataDir, f), 'utf8');
	const rules = new RulesIndex(compileRuleset({ base }).bundle);
	const ctx = { rules, newId: () => `id${++n}` };
	const human = { name: 'Human', category: 'Metahuman' };
	const start = newCharacter({ buildMethod: 'Karma', metatype: human });
	start.created = true;
	const grant = (karma: number) => ({
		type: 'addExpense' as const,
		kind: 'Karma' as const,
		amount: karma,
		reason: 'Run'
	});
	const raise = (times: number) =>
		Array.from({ length: times }, () => ({ type: 'improveSkill' as const, name: 'Pistols' }));
	const plan = (cmd: TrainingCommand, doc = start, items: TrainingItem[] = []) =>
		planTraining(doc, rules, items, cmd);

	it('knows the time and karma of each kind', () => {
		// Attributes: the new rating in weeks. Human attributes start at 1.
		expect(plan(body)).toEqual({ name: 'Body 2', karma: 10, days: 14 });
		// Skill groups: twice the new rating in weeks.
		expect(plan({ type: 'improveSkillGroup', name: 'Firearms' })).toMatchObject({
			name: 'Firearms group 1',
			days: 14
		});
		const pistols = (rating: number) =>
			plan(raise(1)[0], applyCareerCommands(start, [grant(500), ...raise(rating - 1)], ctx));
		expect(pistols(1)).toEqual({ name: 'Pistols 1', karma: 2, days: 1 });
		expect(pistols(4)).toMatchObject({ days: 4 });
		expect(pistols(5)).toMatchObject({ days: 35 });
		expect(pistols(8)).toMatchObject({ days: 56 });
		expect(pistols(9)).toMatchObject({ days: 126 });
		const skilled = applyCareerCommands(start, [grant(500), ...raise(1)], ctx);
		expect(
			plan({ type: 'learnSpecialization', skill: 'Pistols', name: ' Revolvers ' }, skilled)
		).toMatchObject({ name: 'Pistols (Revolvers)', days: 30 });
		const known = applyCareerCommands(
			start,
			[{ type: 'addKnowledgeSkill', name: 'Seattle Gangs', kind: 'Street' }],
			ctx
		);
		const { id } = known.knowledgeSkills[0];
		expect(plan({ type: 'improveKnowledgeSkill', id }, known)).toMatchObject({
			name: expect.stringMatching(/^Seattle Gangs \d$/) as string,
			days: expect.any(Number) as number
		});
		// A test or the GM sets the rest.
		expect(plan({ type: 'learnMartialArt', name: 'Aikido' })).toEqual({
			name: 'Aikido',
			karma: 7,
			days: null
		});
		const mage = { ...start, magEnabled: true, magician: true };
		mage.attributes = { ...mage.attributes, MAG: { base: 5, karma: 0 } };
		expect(plan({ type: 'initiate' }, mage)).toMatchObject({
			name: 'Initiation grade 1',
			days: null
		});
		const emerged = { ...start, resEnabled: true, technomancer: true };
		emerged.attributes = { ...emerged.attributes, RES: { base: 5, karma: 0 } };
		expect(plan({ type: 'initiate' }, emerged).name).toBe('Submersion grade 1');
		expect(() => plan({ type: 'learnSpell', name: 'Fireball' })).toThrow('Only magicians');
	});

	it('can teach a Knowledge skill, but not what has no time yet', () => {
		const known = applyCareerCommands(
			start,
			[{ type: 'addKnowledgeSkill', name: 'Seattle Gangs', kind: 'Street' }],
			ctx
		);
		const cmd: TrainingCommand = { type: 'improveKnowledgeSkill', id: known.knowledgeSkills[0].id };
		expect(isTeachable(cmd)).toBe(true);
		expect(planTraining(known, rules, [], cmd, true).instructor).toBe(true);
		expect(planTraining(known, rules, [], cmd)).not.toHaveProperty('instructor');
		const style: TrainingCommand = { type: 'learnMartialArt', name: 'Aikido' };
		expect(planTraining(start, rules, [], style, true)).toEqual(plan(style));
	});

	it('is slower with Dependents and faster with an instructor', () => {
		const skilled = (rating: number, doc = start) =>
			applyCareerCommands(doc, [grant(500), ...raise(rating - 1)], ctx);
		const taught = (doc: typeof start, cmd = raise(1)[0] as TrainingCommand) =>
			planTraining(doc, rules, [], cmd, true);
		// Six weeks become four and a half, rounded down.
		expect(taught(skilled(6))).toMatchObject({ days: 31, instructor: true });
		expect(taught(start).days).toBe(1);
		// An attribute cannot be taught.
		expect(isTeachable(body)).toBe(false);
		expect(taught(start, body)).toEqual({ name: 'Body 2', karma: 10, days: 14 });
		const kinds = ['Nuisance', 'Inconvenience', 'Demanding'];
		for (const name of kinds.map((k) => `Dependent (${k})`)) {
			const doc = applyCareerCommands(start, [grant(500), { type: 'takeQuality', name }], ctx);
			expect(plan(raise(1)[0], doc).days).toBe(2);
			expect(plan(raise(1)[0], skilled(2, doc)).days).toBe(3);
			expect(plan(body, doc).days).toBe(21);
			expect(taught(skilled(6, doc)).days).toBe(47);
			expect(testedDays(doc, 'learn', 3)).toBe(6);
		}
	});

	const queue = (...commands: TrainingCommand[]) =>
		commands.reduce<TrainingItem[]>((items, command) => {
			const p = plan(command, start, items);
			return [...items, item({ command, ...p, done: p.days ?? 0 })];
		}, []);

	it('plans a raise on top of what is in training, but nothing twice', () => {
		const items = queue(body, body);
		expect(items.map((t) => [t.name, t.karma])).toEqual([
			['Body 2', 10],
			['Body 3', 15]
		]);
		const mage = { ...start, magEnabled: true, magician: true };
		const spell: TrainingCommand = { type: 'learnSpell', name: 'Fireball' };
		const learning = [item({ command: spell, name: 'Fireball' })];
		expect(() => plan(spell, mage, learning)).toThrow('already in training');
		// One that no longer fits is passed over.
		const gone = item({ command: { type: 'learnSpell', name: 'Fireball' } });
		expect(plan(body, start, [gone]).name).toBe('Body 2');
	});

	it('finishes what there is karma for, and the rest only when told to', () => {
		const items = queue(body, { type: 'improveAttribute', abbrev: 'AGI' });
		const doc = applyCareerCommands(start, [grant(12)], ctx);
		const some = finishTraining(doc, rules, items);
		expect(some.applied).toEqual([items[0]]);
		expect(some.finished).toMatchObject([
			{ name: 'Body 2', short: 0 },
			{ name: 'Agility 2', karma: 10, short: 8 }
		]);
		expect(some.finished.map(asksFor)).toEqual([true, true]);
		expect(some.finished.map((f) => asksFor({ ...f, delayed: true }))).toEqual([true, false]);
		const all = finishTraining(doc, rules, items, new Set([items[1].id]));
		expect(all.applied).toEqual(items);
		expect(balances(doc).karma).toBe(12);
	});

	it('says when a training no longer fits the character', () => {
		const items = queue(body);
		const raised = applyCareerCommands(start, [grant(100), body], ctx);
		const [f] = finishTraining(raised, rules, items).finished;
		expect(f.problem).toBe('This would now lead to Body 3, not Body 2.');
		expect(asksFor(f)).toBe(false);
		const spell = item({ command: { type: 'learnSpell', name: 'Fireball' }, done: 10 });
		expect(finishTraining(start, rules, [spell]).finished[0].problem).toMatch('Only magicians');
	});
});
