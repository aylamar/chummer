// SPDX-License-Identifier: GPL-3.0-or-later
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compileRuleset, RulesIndex } from '@chummer/data';
import { parseCharacter } from '@chummer/engine';
import { describe, expect, it } from 'vitest';
import {
	addictionDays,
	addictionPenalties,
	addictionsAhead,
	answerCraving,
	drugStatus,
	moveCraving,
	NO_ADDICTIONS,
	passAddictions,
	takeDrug,
	type AddictionState,
	type DrugUse
} from './addictions.ts';

const runner = (qualities: [string, string?][]) =>
	parseCharacter({
		schemaVersion: 1,
		buildMethod: 'Karma',
		created: true,
		metatype: { name: 'Human', category: 'Metahuman' },
		qualities: qualities.map(([name, extra], i) => ({ id: `q${i}`, name, extra }))
	});

describe('the Addiction Test for a drug (SR5 414)', () => {
	// Rating 8, so the test is after 3 weeks.
	const use = (o: Partial<DrugUse> = {}): DrugUse => ({
		...{ name: 'Jazz', rating: 8, threshold: 3, type: 'Both' },
		...{ since: '2077-05-01', last: '2077-05-01', ...o }
	});
	it('comes after 11 - rating weeks, and each week off lowers its threshold', () => {
		const weekly = use({ last: '2077-05-15' });
		expect(drugStatus(weekly, '2077-05-15')).toEqual({
			...{ test: '2077-05-22', threshold: 3, off: null, waiting: false }
		});
		expect(drugStatus(weekly, '2077-05-22')).toMatchObject({ threshold: 2, waiting: true });
		// It stays due, and gets no easier by waiting.
		expect(drugStatus(weekly, '2078-05-22')).toMatchObject({ threshold: 2, waiting: true });
	});
	it('is off once the threshold is 0', () => {
		expect(drugStatus(use(), '2077-05-15')).toMatchObject({ threshold: 1, off: '2077-05-22' });
		expect(drugStatus(use(), '2077-05-21')).not.toBeNull();
		expect(drugStatus(use(), '2077-05-22')).toBeNull();
	});
	it('comes at once for the strongest drugs', () =>
		expect(drugStatus(use({ rating: 11 }), '2077-05-01')).toMatchObject({
			...{ test: '2077-05-01', off: null, waiting: true }
		}));
});

const dataDir = resolve(import.meta.dirname, '../../../../../.fixtures/data');
describe.skipIf(!existsSync(dataDir))('addictions with real data (needs pnpm fixtures)', () => {
	const base: Record<string, string> = {};
	for (const f of readdirSync(dataDir))
		if (f.endsWith('.xml')) base[f] = readFileSync(join(dataDir, f), 'utf8');
	const rules = new RulesIndex(compileRuleset({ base }).bundle);
	const day = '2077-05-01';
	const all = runner([
		['Addiction (Mild)', 'Cram'],
		['Addiction (Moderate)', 'Gambling'],
		['Addiction (Severe)'],
		['Addiction (Burnout)', 'Bliss'],
		['Dry Addict (Mild)', 'Cram'],
		['Ambidextrous']
	]);

	it('knows when each level craves, and when one can try to quit', () => {
		const ahead = addictionsAhead(all, rules, NO_ADDICTIONS, day);
		expect(ahead).toMatchObject([
			// Cram has rating 4, so 4 weeks clean; Bliss 5.
			{
				id: 'q0',
				next: '2077-06-01',
				type: 'Psychological',
				threshold: 3,
				quit: '2077-05-29',
				waiting: false
			},
			{ id: 'q1', next: '2077-05-15', type: 'Psychological', threshold: null, quit: null },
			{ id: 'q2', next: '2077-05-08', substance: '', quit: null },
			{ id: 'q3', next: '2077-05-02', type: 'Both', quit: '2077-06-05' }
		]);
		const days = ahead.map((a) => addictionDays(a, day, day, '2077-06-05'));
		expect(days).toEqual([
			['2077-06-01'],
			['2077-05-15', '2077-05-29'],
			['2077-05-08', '2077-05-15', '2077-05-22', '2077-05-29', '2077-06-05'],
			['2077-05-02']
		]);
	});

	it('knows the habits the book rates that are no drugs', () => {
		const doc = runner([
			['Addiction (Mild)', 'BTL (Tripchip)'],
			['Addiction (Mild)', 'Hot-sim simsense'],
			['Addiction (Mild)', 'BTL']
		]);
		expect(addictionsAhead(doc, rules, NO_ADDICTIONS, day)).toMatchObject([
			{ threshold: 3, type: 'Psychological', quit: '2077-06-26' },
			{ threshold: 1, quit: '2077-05-22' },
			{ threshold: null, quit: null }
		]);
		// A fix counts toward the next Addiction Test: 11 - 8 weeks.
		const s = answerCraving(doc, rules, NO_ADDICTIONS, 'q0', 'fix', day)!;
		expect(s.drugs).toMatchObject([{ name: 'BTL (Tripchip)', rating: 8, threshold: 3 }]);
	});

	it.each([
		// Addiction Rating and threshold (SR5 p. 414).
		['Alcohol', 3, 2],
		['Soykaf', 1, 2],
		['BTL, Dreamchip', 6, 1],
		['Moodchips', 6, 2],
		['BTL (Personafix)', 7, 2],
		['Tripchip', 8, 3],
		['Hot sim', 3, 1],
		['Legal-strength simsense', 2, 1],
		['Skillwires', 5, 2]
	])('rates %s %i, with threshold %i', (name, rating, threshold) => {
		const { drugs } = takeDrug(runner([]), rules, NO_ADDICTIONS, name, day);
		expect(drugs).toMatchObject([{ name, rating, threshold }]);
	});

	it('goes by the drug on the character before the one in the rules', () => {
		const doc = runner([]);
		const own = { ...{ id: 'd', sourceId: '', name: 'Tripchip', grade: 'Standard' }, qty: 1 };
		doc.drugs = [{ ...own, active: false, components: [] }];
		// Their own mix has no rating of its own, whatever the book says of its name.
		expect(takeDrug(doc, rules, NO_ADDICTIONS, 'Tripchip', day).drugs).toEqual([]);
	});

	it('keeps a craving until it is answered', () => {
		const doc = runner([['Addiction (Severe)', 'cram']]);
		const one = (s: AddictionState, today: string) => addictionsAhead(doc, rules, s, today)[0];
		const later = passAddictions(doc, NO_ADDICTIONS, day, day, '2077-05-20');
		const due = one(later, '2077-05-20');
		expect(due).toMatchObject({ next: '2077-05-08', clean: day, waiting: true });
		// The next ones count from the day it is answered.
		expect(addictionDays(due, '2077-05-20', day, '2077-06-05')).toEqual([
			...['2077-05-08', '2077-05-27', '2077-06-03']
		]);
		const answer = (s: AddictionState, a: 'fix' | 'resisted' | 'withdrawal', today: string) =>
			answerCraving(doc, rules, s, 'q0', a, today)!;
		expect(one(answer(later, 'resisted', '2077-05-20'), '2077-05-20')).toMatchObject({
			...{ next: '2077-05-27', clean: day, waiting: false }
		});
		// Withdrawal lasts until a fix, which counts as taking the drug.
		let s = answer(later, 'withdrawal', '2077-05-20');
		s = answer(s, 'withdrawal', '2077-05-21');
		s = answer(s, 'resisted', '2077-05-21');
		const out = one(s, '2077-05-21');
		expect(out).toMatchObject({ withdrawal: '2077-05-20', waiting: false });
		expect(addictionDays(out, '2077-05-21', day, '2077-06-05')).toEqual([]);
		s = answer(s, 'fix', '2077-05-22');
		expect(s.cravings.q0).toEqual({ next: '2077-05-29', clean: '2077-05-22', withdrawal: null });
		expect(s.drugs).toMatchObject([{ name: 'Cram', since: '2077-05-22' }]);
		expect(moveCraving(doc, s, 'q0', '2077-06-01', day)?.cravings.q0.next).toBe('2077-06-01');
		expect(answerCraving(doc, rules, s, 'gone', 'fix', day)).toBeUndefined();
		expect(moveCraving(doc, s, 'gone', day, day)).toBeUndefined();
	});

	it('waits from the day a craving comes, not the day after', () => {
		const doc = runner([['Addiction (Burnout)', 'Bliss']]);
		const { cravings } = passAddictions(doc, NO_ADDICTIONS, day, day, '2077-05-02');
		const on = (today: string) =>
			addictionsAhead(doc, rules, { cravings, drugs: [] }, today)[0].waiting;
		expect([on(day), on('2077-05-02')]).toEqual([false, true]);
	});

	it('counts doses, and a dose is a fix', () => {
		const doc = runner([['Addiction (Mild)', 'Cram']]);
		let s = takeDrug(doc, rules, NO_ADDICTIONS, 'Cram', day);
		expect(s.cravings.q0).toMatchObject({ next: '2077-06-01', clean: day });
		s = takeDrug(doc, rules, s, 'cram', '2077-05-10');
		expect(s.drugs).toMatchObject([{ since: day, last: '2077-05-10', rating: 4, threshold: 3 }]);
		// Rating 4: 7 weeks. Left alone from May 10, it is off after 3.
		expect(addictionsAhead(doc, rules, s, '2077-05-10')[1]).toMatchObject({
			...{ kind: 'drug', next: '2077-06-19', off: '2077-05-31', waiting: false }
		});
		// A dose after that starts over.
		expect(takeDrug(doc, rules, s, 'Cram', '2077-06-02').drugs[0].since).toBe('2077-06-02');
		expect(addictionsAhead(doc, rules, s, '2077-06-02')).toHaveLength(1);
		// Once the test waits, another dose does not change it.
		const due = { cravings: {}, drugs: [{ ...s.drugs[0], last: '2077-06-15' }] };
		expect(takeDrug(doc, rules, due, 'Cram', '2077-06-25').drugs).toEqual(due.drugs);
		// Deepweed has no threshold, and the rules do not know the other.
		expect(takeDrug(doc, rules, NO_ADDICTIONS, 'Deepweed', day).drugs).toEqual([]);
		expect(takeDrug(doc, rules, NO_ADDICTIONS, 'Soycaf', day).drugs).toEqual([]);
	});

	it('stands still for a character that is left out of the time', () => {
		const doc = runner([['Addiction (Mild)', 'Cram']]);
		const s = takeDrug(doc, rules, NO_ADDICTIONS, 'Cram', day);
		s.cravings.q0.withdrawal = day;
		const moved = passAddictions(doc, s, day, day, '2077-05-31', true);
		expect(moved.cravings.q0).toEqual({
			...{ next: '2077-07-01', clean: '2077-05-31', withdrawal: '2077-05-31' }
		});
		expect(moved.drugs).toMatchObject([{ since: '2077-05-31', last: '2077-05-31' }]);
		// Otherwise the drug was left alone for so long that it no longer counts.
		expect(passAddictions(doc, s, day, day, '2077-05-31').drugs).toEqual([]);
		// Days that were counted before do not count again.
		expect(passAddictions(doc, s, day, '2077-06-10', '2077-05-31', true)).toEqual({
			...s,
			drugs: []
		});
	});

	it('costs dice in withdrawal, and Social ones at any time when it is bad', () => {
		const social = { label: 'Severe addiction', kind: 'Social', value: -2 };
		// Burnout loses its 3 dice through the quality itself.
		expect(addictionPenalties(all, rules, null)).toEqual([social]);
		const withdrawal = { next: day, clean: day, withdrawal: day };
		const state = {
			cravings: { q0: withdrawal, q1: withdrawal, q2: withdrawal, q3: withdrawal },
			drugs: []
		};
		const lost = (label: string, kind: string, value: number) => ({ label, kind, value });
		expect(addictionPenalties(all, rules, state)).toEqual([
			lost('Cram withdrawal', 'Mental', -2),
			lost('Gambling withdrawal', 'Mental', -4),
			lost('Addiction withdrawal', 'Mental', -4),
			social,
			lost('Bliss withdrawal', 'Mental', -6),
			lost('Bliss withdrawal', 'Physical', -6)
		]);
		const kamikaze = runner([['Addiction (Mild)', 'Kamikaze']]);
		expect(addictionPenalties(kamikaze, rules, state).map((p) => p.kind)).toEqual(['Physical']);
	});

	it('stays inside the calendar', () => {
		const doc = runner([['Addiction (Mild)', 'Cram']]);
		const [a] = addictionsAhead(doc, rules, NO_ADDICTIONS, '8999-12-31');
		expect(a.next).toBe('8999-12-31');
		expect(addictionDays(a, '8999-12-31', '8999-12-01', '9000-01-08')).toEqual(['8999-12-31']);
	});
});
