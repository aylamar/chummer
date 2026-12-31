// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { buildSettings, checkBuild } from './build.ts';
import { newCharacter, type Character } from './character.ts';
import {
	applyCareerCommand,
	applyCareerCommands,
	balances,
	initiationCost,
	learningKarma,
	purchase,
	startCareer,
	startingNuyenDice,
	startingNuyenOptions,
	upgradeCosts,
	type AnyCommand,
	type LearnKind
} from './career.ts';
import { collectImprovements } from './collect.ts';
import { expenseLog } from './expenses.ts';
import {
	applyCommand,
	applyCommands,
	CommandError,
	purchaseChoices,
	type Command
} from './commands.ts';
import { buildSheet, skillGroupState } from './sheet.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe.skipIf(!haveCharacters)('career mode', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `k-${++n}`, now: () => '2077-01-01T00:00:00.000Z' };
	const sheetOf = (doc: Character) =>
		buildSheet(doc, { rules, improvements: collectImprovements(doc, rules).improvements });

	/** A finished priority mage with leftover karma and nuyen. */
	function mage(): Character {
		const human = { name: 'Human', category: 'Metahuman' };
		const cmds: Command[] = [
			{ type: 'setPriority', category: 'metatype', value: 'D' },
			{ type: 'setPriority', category: 'attributes', value: 'B' },
			{ type: 'setPriority', category: 'special', value: 'A' },
			{ type: 'setPriority', category: 'skills', value: 'C' },
			{ type: 'setPriority', category: 'resources', value: 'E' },
			{ type: 'setTalent', talent: 'Magician' },
			{ type: 'setAttribute', abbrev: 'WIL', base: 3 },
			{ type: 'setSkill', name: 'Spellcasting', base: 5 },
			{ type: 'addKnowledgeSkill', name: 'Magic Theory', kind: 'Academic' }
		];
		const doc = applyCommands(
			newCharacter({ buildMethod: 'Priority', metatype: human }),
			cmds,
			ctx
		);
		const improvements = collectImprovements(doc, rules).improvements;
		const sheet = buildSheet(doc, { rules, improvements });
		return startCareer(doc, checkBuild(doc, { rules, improvements, sheet }), {
			...ctx,
			startingNuyen: { roll: 3 }
		});
	}

	it('prices a purchase the way it is charged, and says what there is to choose', () => {
		const doc = mage();
		const item = { type: 'addItem', kind: 'cyberware', name: 'Wired Reflexes' } as const;
		expect(purchaseChoices(doc, item, ctx)).toEqual({ rating: { min: 1, max: 3 } });
		expect(purchase(doc, { item: { ...item, rating: 2 } }, ctx).cost).toBe(149000);
		expect(purchase(doc, { item: { ...item, rating: 2 }, markup: 10 }, ctx).cost).toBe(163900);
		expect(purchase(doc, { item, free: true }, ctx).cost).toBe(0);
		const ammo = { type: 'addItem', kind: 'gear', name: 'Ammo: Regular Ammo', qty: 50 } as const;
		expect(purchaseChoices(doc, ammo, ctx)).toEqual({ box: 10 });
		const bought = purchase(doc, { item: ammo }, ctx);
		expect(bought.cost).toBe(100);
		expect(bought.next.gear.find((g) => g.id === bought.id)?.qty).toBe(50);
		// Nothing is paid until the item is bought.
		expect(balances(bought.next)).toEqual(balances(doc));
		const pistol = { type: 'addItem', kind: 'weapon', name: 'Ares Predator V' } as const;
		expect(purchaseChoices(doc, pistol, ctx)).toEqual({});
		expect(purchaseChoices(doc, { ...pistol, name: 'Nothing like it' }, ctx)).toEqual({});
	});

	it('starts with leftover karma (up to 7), nuyen (up to 5,000) and the lifestyle roll', () => {
		const doc = mage();
		expect(doc.created).toBe(true);
		// No lifestyle: Street (1D6 x 20) is added and the roll of 3 gives 60.
		expect(doc.lifestyles.map((l) => l.name)).toEqual(['Street']);
		expect(doc.expenses.map((e) => e.reason)).toEqual(['Starting Karma', 'Starting Nuyen']);
		expect(balances(doc)).toEqual({ karma: 7, nuyen: 5060, karmaEarned: 7 });
	});

	it('checks the starting nuyen roll against the lifestyle dice', () => {
		const human = { name: 'Human', category: 'Metahuman' };
		let doc = applyCommands(
			newCharacter({ buildMethod: 'Karma', metatype: human }),
			[{ type: 'addItem', kind: 'lifestyle', name: 'Low' }],
			ctx
		);
		expect(startingNuyenDice(doc, rules)).toMatchObject({ name: 'Low', dice: 3, multiplier: 60 });
		const improvements = collectImprovements(doc, rules).improvements;
		const build = checkBuild(doc, {
			rules,
			improvements,
			sheet: buildSheet(doc, { rules, improvements })
		});
		for (const roll of [undefined, 2, 19, 3.5])
			expect(() =>
				startCareer(doc, build, {
					...ctx,
					startingNuyen: roll === undefined ? undefined : { roll }
				})
			).toThrow(/Roll 3D6 for Low/);
		doc = startCareer(doc, build, { ...ctx, startingNuyen: { roll: 10 } });
		expect(doc.expenses.at(-1)).toMatchObject({ reason: 'Starting Nuyen' });
		// The lifestyle overspends the empty nuyen pool; a negative leftover carries nothing over.
		expect(balances(doc).nuyen).toBe(600);
		expect(
			startingNuyenOptions(newCharacter({ buildMethod: 'Karma', metatype: human }), rules)
		).toEqual([{ lifestyleId: '', name: 'Street', dice: 1, multiplier: 20 }]);
		expect(startingNuyenOptions(doc, rules).map((o) => o.name)).toEqual(['Low']);
		expect(
			startingNuyenDice(newCharacter({ buildMethod: 'Karma', metatype: human }), rules)
		).toBeUndefined();
	});

	it('files gear under locations, free in play, and clears them when removed', () => {
		let doc = mage();
		doc = applyCareerCommands(
			doc,
			[
				{ type: 'addLocation', list: 'armor', name: ' Safehouse ' },
				{ type: 'addLocation', list: 'armor', name: 'Safehouse' }
			],
			ctx
		);
		expect(doc.locations.armor).toEqual(['Safehouse']);
		const armor = doc.armor[0];
		if (armor) {
			doc = applyCareerCommand(
				doc,
				{ type: 'updateItem', kind: 'armor', id: armor.id, location: 'Safehouse', equipped: false },
				ctx
			);
			expect(doc.armor[0]).toMatchObject({ location: 'Safehouse', equipped: false });
		}
		doc = applyCareerCommand(
			doc,
			{ type: 'removeLocation', list: 'armor', name: 'Safehouse' },
			ctx
		);
		expect(doc.locations.armor).toEqual([]);
		expect(doc.armor.every((a) => a.location === undefined)).toBe(true);
		for (const bad of [
			{ type: 'addLocation', list: 'drones' as 'gear', name: 'x' },
			{ type: 'addLocation', list: 'gear', name: '  ' }
		] as const)
			expect(() => applyCareerCommand(doc, bad, ctx)).toThrow(CommandError);
	});

	it('totals street cred, notoriety and public awareness as Chummer does', () => {
		let doc = applyCareerCommand(
			mage(),
			{ type: 'addExpense', kind: 'Karma', amount: 47, reason: 'Run' },
			ctx
		);
		const earned = balances(doc).karmaEarned;
		const base = sheetOf(doc);
		expect(base.streetCred).toBe(Math.floor(earned / 10));
		doc = applyCareerCommand(
			doc,
			{
				type: 'setReputation',
				streetCred: 2,
				notoriety: 1,
				publicAwareness: 1,
				burntStreetCred: 3
			},
			ctx
		);
		const s = sheetOf(doc);
		expect(s.streetCred).toBe(Math.max(0, Math.floor(earned / 10) - 3 + 2));
		// Burnt street cred also lowers notoriety by half, rounded down.
		expect(s.notoriety).toBe(base.notoriety + 1 - 1);
		expect(s.publicAwareness).toBe(base.publicAwareness + 1);
		expect(s.reputation).toEqual({
			manual: { streetCred: 2, notoriety: 1, publicAwareness: 1 },
			burnt: 3
		});
		expect(() =>
			applyCareerCommand(doc, { type: 'setReputation', burntStreetCred: -1 }, ctx)
		).toThrow(CommandError);
	});

	it('caps public awareness at 1 with Erased, as Character.TotalPublicAwareness does', () => {
		let doc = applyCareerCommand(mage(), { type: 'setReputation', publicAwareness: 4 }, ctx);
		const before = sheetOf(doc).publicAwareness;
		expect(before).toBeGreaterThan(1);
		doc = applyCommand(doc, { type: 'addItem', kind: 'quality', name: 'Erased' }, ctx);
		expect(sheetOf(doc).publicAwareness).toBe(1);
		// Below 1 it is left alone.
		doc = applyCareerCommand(doc, { type: 'setReputation', publicAwareness: -before - 2 }, ctx);
		expect(sheetOf(doc).publicAwareness).toBeLessThan(1);
	});

	it('tracks skill group state and refuses to raise a broken group', () => {
		let doc = mage();
		const created = applyCommands(
			doc,
			[{ type: 'setSkillGroup', name: 'Conjuring', karma: 1 }],
			ctx
		);
		// In creation the group has no own-rank members, so points and karma are both allowed.
		const createState = skillGroupState(
			{ ...created, created: false },
			rules,
			sheetOf(created).skills,
			'Conjuring'
		);
		expect(createState.skills).toEqual(['Banishing', 'Binding', 'Summoning']);
		expect(createState).toMatchObject({ canUsePoints: true, canUseKarma: true, broken: false });
		const withPoints = applyCommand(created, { type: 'setSkill', name: 'Summoning', base: 2 }, ctx);
		expect(
			skillGroupState({ ...withPoints, created: false }, rules, [], 'Conjuring')
		).toMatchObject({ canUsePoints: false, canUseKarma: false });

		doc = applyCareerCommands(
			doc,
			[
				{ type: 'addExpense', kind: 'Karma', amount: 100, reason: 'Run' },
				{ type: 'improveSkillGroup', name: 'Conjuring' },
				{ type: 'improveSkill', name: 'Summoning' }
			],
			ctx
		);
		const group = sheetOf(doc).skillGroups.find((g) => g.name === 'Conjuring')!;
		expect(group.broken).toBe(true);
		expect(() =>
			applyCareerCommand(doc, { type: 'improveSkillGroup', name: 'Conjuring' }, ctx)
		).toThrow(/broken/);
	});

	it('says what a record will cost before it is learned', () => {
		let doc = mage();
		const gain = (amount: number): AnyCommand => ({
			type: 'addExpense',
			kind: 'Karma',
			amount,
			reason: 'Run'
		});
		doc = applyCareerCommands(
			doc,
			[gain(200), { type: 'initiate' }, { type: 'learnMartialArt', name: 'Aikido' }],
			ctx
		);
		const art = doc.martialArts[0]!.id;
		const grade = doc.initiationGrades[0]!.id;
		/** The cost listed, after checking that it is what learning it takes off the karma. */
		const listed = (kind: LearnKind, name: string, cmd: AnyCommand, parentId?: string) => {
			const cost = learningKarma(doc, rules)(kind, rules.find(kind, '', name), parentId);
			const next = applyCareerCommand(doc, cmd, ctx);
			expect(balances(doc).karma - balances(next).karma, name).toBe(cost);
			return { cost, next };
		};
		expect(listed('skill', 'Archery', { type: 'improveSkill', name: 'Archery' }).cost).toBe(2);
		expect(
			listed('skill', 'Spellcasting', { type: 'improveSkill', name: 'Spellcasting' }).cost
		).toBe(12);
		expect(listed('spell', 'Manabolt', { type: 'learnSpell', name: 'Manabolt' }).cost).toBe(5);
		expect(listed('martialArt', 'Karate', { type: 'learnMartialArt', name: 'Karate' }).cost).toBe(
			7
		);
		// Qualities cost twice their karma in play, and negative ones give none.
		expect(
			listed('quality', 'Ambidextrous', { type: 'takeQuality', name: 'Ambidextrous' }).cost
		).toBe(8);
		expect(listed('quality', 'Bad Luck', { type: 'takeQuality', name: 'Bad Luck' }).cost).toBe(0);
		// The first technique of a style and the first metamagic of a grade are free.
		const technique = (name: string) =>
			listed('technique', name, { type: 'learnMartialArt', name, parentId: art }, art);
		const first = technique('Counterstrike');
		expect(first.cost).toBe(0);
		doc = first.next;
		expect(technique('Called Shot (Disarm)').cost).toBe(5);
		const metamagic = (name: string) =>
			listed('metamagic', name, { type: 'learnMetamagic', name, parentId: grade }, grade);
		for (const name of ['Centering', 'Masking']) {
			const art = listed('art', name, { type: 'learnMetamagic', name, parentId: grade, art: true });
			expect(art.cost).toBe(0);
			doc = art.next;
		}
		const centering = metamagic('Centering');
		expect(centering.cost).toBe(0);
		doc = centering.next;
		expect(metamagic('Masking').cost).toBe(15);
	});

	it('burns Edge: bought points first, then the metatype minimum, and karma brings it back', () => {
		const edge = (d: Character) => sheetOf(d).attributes.find((a) => a.abbrev === 'EDG')!;
		const burn = { type: 'burnEdge' } as const;
		const raise = { type: 'improveAttribute', abbrev: 'EDG' } as const;
		const start = mage();
		start.expenses.push({ ...start.expenses[0]!, type: 'Karma', amount: 100 });
		start.attributes.EDG = { base: 1, karma: 1 };
		start.condition.edge = 4;
		// A human has 2 Edge, and here one point from creation and one from karma.
		expect(edge(start).totalValue).toBe(4);
		const steps = [start];
		for (let i = 0; i < 4; i++) steps.push(applyCareerCommand(steps.at(-1)!, burn, ctx));
		expect(
			steps.map((d) => [
				edge(d).totalValue,
				d.attributes.EDG!.karma,
				d.attributes.EDG!.base,
				d.burnedEdge,
				d.condition.edge
			])
		).toEqual([
			[4, 1, 1, 0, 4],
			[3, 0, 1, 0, 3],
			[2, 0, 0, 0, 2],
			[1, 0, 0, 1, 1],
			[0, 0, 0, 2, 0]
		]);
		// Burning costs no karma.
		expect(steps[4]!.expenses).toEqual(start.expenses);
		expect(edge(steps[3]!).formula?.parts).toEqual([
			{ label: 'Metatype minimum', value: 2 },
			{ label: 'Burned', value: -1 }
		]);
		expect(() => applyCareerCommand(steps[4]!, burn, ctx)).toThrow('No Edge left to burn.');

		const raised = applyCareerCommands(steps[3]!, [raise, raise], ctx);
		expect(edge(raised).totalValue).toBe(3);
		expect(raised).toMatchObject({ burnedEdge: 0, attributes: { EDG: { karma: 1 } } });
		expect(balances(raised).karma).toBe(balances(start).karma - 2 * 5 - 3 * 5);
		let undone = raised;
		for (let i = 0; i < 2; i++)
			undone = applyCareerCommand(
				undone,
				{ type: 'undoExpense', index: undone.expenses.length - 1 },
				ctx
			);
		expect(undone).toEqual(steps[3]);
	});

	it('spends karma on attributes and skills at Chummer costs, and undoes it', () => {
		let doc = applyCareerCommand(
			mage(),
			{ type: 'addExpense', kind: 'Karma', amount: 100, reason: 'Run' },
			ctx
		);
		const before = sheetOf(doc);
		const wil = before.attributes.find((a) => a.abbrev === 'WIL')!.value;
		const costs = upgradeCosts(doc, before, rules);
		expect(costs.attributes.WIL).toBe((wil + 1) * 5);
		expect(costs.skills.Spellcasting).toBe(6 * 2);

		doc = applyCareerCommands(
			doc,
			[
				{ type: 'improveAttribute', abbrev: 'WIL' },
				{ type: 'improveSkill', name: 'Spellcasting' },
				{ type: 'improveSkill', name: 'Sneaking' },
				{ type: 'improveKnowledgeSkill', id: doc.knowledgeSkills[0]!.id },
				{ type: 'improveSkillGroup', name: 'Conjuring' }
			],
			ctx
		);
		const after = sheetOf(doc);
		expect(after.attributes.find((a) => a.abbrev === 'WIL')!.value).toBe(wil + 1);
		expect(after.skills.find((s) => s.name === 'Spellcasting')!.rating).toBe(6);
		expect(after.skills.find((s) => s.name === 'Sneaking')!.rating).toBe(1);
		expect(after.skills.find((s) => s.name === 'Summoning')!.rating).toBe(1);
		// 107 - WIL - Spellcasting 12 - new Sneaking 2 - new knowledge 1 - new group 5.
		expect(balances(doc).karma).toBe(107 - costs.attributes.WIL! - 12 - 2 - 1 - 5);

		// Undo every purchase, newest first.
		for (let i = doc.expenses.length - 1; i >= 3; i--)
			doc = applyCareerCommand(doc, { type: 'undoExpense', index: i }, ctx);
		const undone = sheetOf(doc);
		expect(undone.attributes.find((a) => a.abbrev === 'WIL')!.value).toBe(wil);
		expect(undone.skills.find((s) => s.name === 'Spellcasting')!.rating).toBe(5);
		expect(balances(doc).karma).toBe(107);
	});

	it('dates, refunds and edits log entries by hand as Chummer does', () => {
		const start = mage();
		const add = (doc: Character, extra: object) =>
			applyCareerCommand(
				doc,
				{ type: 'addExpense', kind: 'Karma', amount: 5, reason: 'Run', ...extra },
				ctx
			);
		let doc = add(start, { date: '2076-05-01' });
		doc = add(doc, { amount: 3, refund: true, date: '2076-04-01T18:30' });
		expect(doc.expenses.slice(-2)).toMatchObject([
			{ date: '2076-05-01T00:00:00', refund: false },
			{ date: '2076-04-01T18:30:00', refund: true }
		]);
		expect(balances(doc)).toMatchObject({ karma: 15, karmaEarned: 12 });
		// Oldest first, whatever order they were added in.
		expect(expenseLog(doc, 'Karma').map((e) => [e.index, e.amount, e.balance])).toEqual([
			[3, 3, 3],
			[2, 5, 8],
			[0, 7, 15]
		]);

		doc = applyCareerCommand(
			doc,
			{ type: 'editExpense', index: 2, date: '2076-03-01', reason: 'Milk run', amount: 6 },
			ctx
		);
		expect(doc.expenses[2]).toMatchObject({
			date: '2076-03-01T00:00:00',
			reason: 'Milk run',
			amount: 6
		});

		// A purchase keeps its amount, but its date and reason can change.
		doc = applyCareerCommand(doc, { type: 'improveSkill', name: 'Spellcasting' }, ctx);
		const index = doc.expenses.length - 1;
		const edit = (e: object) =>
			applyCareerCommand(doc, { type: 'editExpense', index, ...e }, ctx).expenses[index];
		expect(edit({ reason: 'Trained', amount: -12 })).toMatchObject({
			reason: 'Trained',
			amount: -12,
			undo: { kind: 'ImproveSkill' }
		});
		expect(() => edit({ amount: -1 })).toThrow(/by hand/);
		expect(() => edit({ date: '2076-02-30' })).toThrow('Enter a date.');
		expect(() => edit({ index: 99 })).toThrow(/not in the log/);
		expect(() => add(doc, { date: 'soon' })).toThrow('Enter a date.');
		// Chummer refuses to spend more than is left.
		expect(() => add(start, { amount: -8 })).toThrow('Not enough karma: 8 needed, 7 left.');
		expect(balances(add(start, { amount: -7 })).karma).toBe(0);
		// In a log kept in in-game dates, new entries follow the newest one.
		const later = add(add(start, { date: '2080-02-03' }), {});
		expect(later.expenses.at(-1)!.date).toBe('2080-02-03T00:00:00');
		// Exchanged karma still counts as earned.
		const exchanged = add(start, { amount: -2 });
		exchanged.expenses.at(-1)!.forceCareerVisible = true;
		expect(balances(exchanged).karmaEarned).toBe(5);
	});

	it('charges new spells at SpellKarmaCost for their kind', () => {
		let doc = applyCareerCommand(
			mage(),
			{ type: 'addExpense', kind: 'Karma', amount: 50, reason: 'Run' },
			ctx
		);
		doc = applyCommand(
			doc,
			{ type: 'addItem', kind: 'quality', name: 'Dedicated Spellslinger' },
			ctx
		);
		const start = balances(doc).karma;
		expect(upgradeCosts(doc, sheetOf(doc), rules).spell).toBe(4);
		// A free spell for each rank of Spellcasting comes first.
		const free = ['Stunbolt', 'Powerbolt', 'Fireball', 'Heal', 'Armor', 'Levitate'];
		const ranks = sheetOf(doc).skills.find((s) => s.name === 'Spellcasting')?.totalBaseRating ?? 0;
		for (const name of free.slice(0, ranks))
			doc = applyCareerCommand(doc, { type: 'learnSpell', name }, ctx);
		expect(balances(doc).karma).toBe(start);
		doc = applyCareerCommand(doc, { type: 'learnSpell', name: 'Manabolt' }, ctx);
		expect(balances(doc).karma).toBe(start - 4);
		// Rituals are not "Spells", so the discount does not reach them.
		doc = applyCareerCommand(doc, { type: 'learnSpell', name: 'Ward' }, ctx);
		expect(balances(doc).karma).toBe(start - 4 - 5);
	});

	it('learns spells and buys gear, refusing what it cannot afford', () => {
		let doc = mage();
		doc = applyCareerCommands(
			doc,
			[
				{ type: 'learnSpell', name: 'Manabolt' },
				{ type: 'buy', item: { type: 'addItem', kind: 'armor', name: 'Armor Jacket' } }
			],
			ctx
		);
		expect(doc.spells.map((s) => s.name)).toEqual(['Manabolt']);
		expect(balances(doc)).toMatchObject({ karma: 2, nuyen: 4060 });
		expect(doc.expenses.at(-1)).toMatchObject({ reason: 'Purchased Armor Jacket', amount: -1000 });

		expect(() => applyCareerCommand(doc, { type: 'learnSpell', name: 'Stunbolt' }, ctx)).toThrow(
			/Not enough karma/
		);
		expect(() =>
			applyCareerCommand(
				doc,
				{
					type: 'buy',
					item: { type: 'addItem', kind: 'cyberware', name: 'Wired Reflexes', rating: 3 }
				},
				ctx
			)
		).toThrow(/Not enough nuyen/);
		expect(() =>
			applyCareerCommand(doc, { type: 'learnComplexForm', name: 'Cleaner' }, ctx)
		).toThrow(/technomancers/);

		// Undo the purchase and the spell.
		doc = applyCareerCommand(doc, { type: 'undoExpense', index: doc.expenses.length - 1 }, ctx);
		doc = applyCareerCommand(doc, { type: 'undoExpense', index: doc.expenses.length - 1 }, ctx);
		expect(doc.armor).toEqual([]);
		expect(doc.spells).toEqual([]);
		expect(balances(doc)).toMatchObject({ karma: 7, nuyen: 5060 });
	});

	it('initiates for karma, raising the Magic maximum', () => {
		let doc = applyCareerCommand(
			mage(),
			{ type: 'addExpense', kind: 'Karma', amount: 30, reason: 'Run' },
			ctx
		);
		const max = sheetOf(doc).specialAttributes.find((a) => a.abbrev === 'MAG')!.totalMaximum;
		expect(upgradeCosts(doc, sheetOf(doc), rules).initiation).toBe(13);
		doc = applyCareerCommand(doc, { type: 'initiate', ordeal: true }, ctx);
		expect(doc.initiationGrades).toMatchObject([{ grade: 1, ordeal: true }]);
		expect(balances(doc).karma).toBe(37 - 12);
		expect(sheetOf(doc).specialAttributes.find((a) => a.abbrev === 'MAG')!.totalMaximum).toBe(
			max + 1
		);
		doc = applyCareerCommand(doc, { type: 'undoExpense', index: doc.expenses.length - 1 }, ctx);
		expect(doc.initiationGrades).toEqual([]);
	});

	it('computes initiation discounts like InitiationGrade.KarmaCost', () => {
		const settings = buildSettings(mage(), rules);
		expect(initiationCost(1, { technomancer: false }, settings)).toBe(13);
		expect(initiationCost(2, { technomancer: false, group: true, schooling: true }, settings)).toBe(
			13
		);
		// 19 * 0.8 = 15.2: StandardRound rounds up.
		expect(initiationCost(3, { technomancer: true, ordeal: true }, settings)).toBe(16);
		// 13 * 0.9 = 11.7 rounds up; 70 * 0.9 = 63 exactly, with no binary noise pushing it to 64.
		expect(initiationCost(1, { technomancer: false, group: true }, settings)).toBe(12);
		expect(initiationCost(20, { technomancer: false, schooling: true }, settings)).toBe(63);
	});

	it('allows free edits, manual expenses and refuses creation-only or bad commands', () => {
		const doc = mage();
		const named = applyCareerCommand(
			doc,
			{ type: 'setIdentity', field: 'alias', value: 'Hex' },
			ctx
		);
		expect(named.identity.alias).toBe('Hex');
		const spent = applyCareerCommand(
			doc,
			{ type: 'addExpense', kind: 'Nuyen', amount: -250.5, reason: 'Bribe' },
			ctx
		);
		expect(balances(spent).nuyen).toBe(4809.5);
		expect(spent.expenses.at(-1)!.undo?.kind).toBe('ManualSubtract');
		const back = applyCareerCommand(spent, { type: 'undoExpense', index: 2 }, ctx);
		expect(balances(back).nuyen).toBe(5060);
		// Chummer marks the starting entries ManualAdd, so they can be taken back.
		expect(balances(applyCareerCommand(doc, { type: 'undoExpense', index: 1 }, ctx)).nuyen).toBe(0);

		const bad: AnyCommand[] = [
			{ type: 'setPriority', category: 'skills', value: 'A' },
			{ type: 'addExpense', kind: 'Karma', amount: 0, reason: '' },
			{ type: 'addExpense', kind: 'Nuyen', amount: 1e12, reason: '' },
			{ type: 'addExpense', kind: 'Essence' as 'Karma', amount: 1, reason: '' },
			{ type: 'improveAttribute', abbrev: 'XYZ' as 'BOD' },
			{ type: 'improveSkill', name: 'Underwater Basket Weaving' },
			{ type: 'improveKnowledgeSkill', id: 'missing' },
			{ type: 'improveSkillGroup', name: 'Nope' },
			{ type: 'buy', item: { type: 'addItem', kind: 'quality', name: 'Lucky' } },
			{ type: 'removeQuality', id: 'missing' },
			{ type: 'undoExpense', index: 99 }
		];
		for (const cmd of bad) expect(() => applyCareerCommand(doc, cmd, ctx)).toThrow(CommandError);

		// Entries Chummer wrote point at its own object ids: undoing them would refund without
		// taking anything back, so it is refused.
		const undo = (kind: string, objectId: string) => ({
			...doc,
			expenses: [
				...doc.expenses,
				{
					date: '',
					amount: -10,
					reason: 'x',
					type: 'Karma' as const,
					refund: false,
					undo: { kind, objectId }
				}
			]
		});
		for (const [kind, id] of [
			['ImproveAttribute', '0b4a8a1e-0000-4000-8000-000000000000'],
			['ImproveSkill', 'Pistols'],
			['ImproveSkillGroup', 'Firearms'],
			['ImproveInitiateGrade', 'missing'],
			['AddGear', 'missing'],
			['AddQuality', 'missing']
		])
			expect(() =>
				applyCareerCommand(undo(kind!, id!), { type: 'undoExpense', index: 2 }, ctx)
			).toThrow(/cannot be undone here/);
		const building = { ...doc, created: false };
		expect(() =>
			applyCareerCommand(building, { type: 'setIdentity', field: 'alias', value: 'x' }, ctx)
		).toThrow(/still being built/);
	});

	it('refuses initiation for mundanes and raising a maxed attribute', () => {
		const human = { name: 'Human', category: 'Metahuman' };
		const mundane = startCareer(
			newCharacter({ buildMethod: 'Karma', metatype: human }),
			{
				pools: { karma: { used: 0, available: 100 }, nuyen: { used: 0, available: 0 } },
				settings: buildSettings(newCharacter({ buildMethod: 'Karma', metatype: human }), rules)
			} as unknown as Parameters<typeof startCareer>[1],
			{ ...ctx, startingNuyen: { roll: 1 } }
		);
		expect(() => applyCareerCommand(mundane, { type: 'initiate' }, ctx)).toThrow(/awakened/);
		const maxed = { ...mundane, attributes: { BOD: { base: 0, karma: 5 } } };
		expect(() =>
			applyCareerCommand(maxed, { type: 'improveAttribute', abbrev: 'BOD' }, ctx)
		).toThrow(/maximum/);
	});

	it('bonds a focus for karma, undoes it, and binds spirits for free', () => {
		let doc = applyCareerCommand(
			mage(),
			{
				type: 'buy',
				item: { type: 'addItem', kind: 'gear', name: 'Spellcasting Focus, Combat', rating: 1 }
			},
			ctx
		);
		const focus = doc.gear.at(-1)!;
		doc = applyCareerCommand(doc, { type: 'bondFocus', gearId: focus.id }, ctx);
		// Spellcasting focus: Force 1 x 2 karma.
		expect(balances(doc).karma).toBe(5);
		expect(doc.expenses.at(-1)).toMatchObject({
			reason: 'Bond Spellcasting Focus, Combat',
			undo: { kind: 'BindFocus' }
		});
		const undone = applyCareerCommand(
			doc,
			{ type: 'undoExpense', index: doc.expenses.length - 1 },
			ctx
		);
		expect(undone.foci).toEqual([]);
		expect(balances(undone).karma).toBe(7);
		// Unbonding by hand first leaves nothing to undo.
		const unbonded = applyCareerCommand(doc, { type: 'unbondFocus', gearId: focus.id }, ctx);
		expect(() =>
			applyCareerCommand(
				unbonded,
				{ type: 'undoExpense', index: unbonded.expenses.length - 1 },
				ctx
			)
		).toThrow(CommandError);
		const bound = applyCareerCommands(
			doc,
			[
				{ type: 'setTradition', name: 'Hermetic' },
				{ type: 'addSpirit', name: 'Spirit of Fire', force: 2, services: 3 }
			],
			ctx
		);
		expect(bound.spirits).toHaveLength(1);
		expect(balances(bound).karma).toBe(5);
	});

	it('buys an accessory for a weapon and undoes it', () => {
		let doc = applyCareerCommand(
			mage(),
			{ type: 'buy', item: { type: 'addItem', kind: 'weapon', name: 'Ares Predator V' } },
			ctx
		);
		const w = doc.weapons.at(-1)!;
		const before = balances(doc).nuyen;
		doc = applyCareerCommand(
			doc,
			{
				type: 'buy',
				item: { type: 'addItem', kind: 'accessory', name: 'Imaging Scope', parentId: w.id }
			},
			ctx
		);
		expect(balances(doc).nuyen).toBeLessThan(before);
		expect(doc.expenses.at(-1)?.undo?.kind).toBe('AddWeaponAccessory');
		const undone = applyCareerCommand(
			doc,
			{ type: 'undoExpense', index: doc.expenses.length - 1 },
			ctx
		);
		expect(balances(undone).nuyen).toBe(before);
		expect(undone.weapons.at(-1)!.accessories.some((a) => a.name === 'Imaging Scope')).toBe(false);
	});

	it('learns a martial art and its techniques with karma, and undoes them', () => {
		let doc = applyCareerCommand(
			mage(),
			{ type: 'addExpense', kind: 'Karma', amount: 30, reason: 'Run' },
			ctx
		);
		const start = balances(doc).karma;
		doc = applyCareerCommand(doc, { type: 'learnMartialArt', name: 'Aikido' }, ctx);
		const art = doc.martialArts.at(-1)!;
		expect(balances(doc).karma).toBe(start - 7);
		expect(doc.expenses.at(-1)).toMatchObject({
			reason: 'Learn Aikido',
			undo: { kind: 'AddMartialArt', objectId: art.id }
		});
		// The first technique comes with the style; later ones cost KarmaTechnique (5).
		const learn = (name: string) =>
			(doc = applyCareerCommand(doc, { type: 'learnMartialArt', name, parentId: art.id }, ctx));
		learn('Counterstrike');
		expect(balances(doc).karma).toBe(start - 7);
		learn('Called Shot (Disarm)');
		expect(balances(doc).karma).toBe(start - 12);
		expect(doc.expenses.at(-1)?.undo?.kind).toBe('AddMartialArtTechnique');
		expect(() => learn('Ballestra')).toThrow(CommandError);
		expect(() =>
			applyCareerCommand(
				doc,
				{ type: 'learnMartialArt', name: 'Called Shot (Feint)', parentId: 'x' },
				ctx
			)
		).toThrow('Pick the martial art to add it to.');

		doc = applyCareerCommand(doc, { type: 'undoExpense', index: doc.expenses.length - 1 }, ctx);
		expect(doc.martialArts.at(-1)!.techniques.map((t) => t.name)).toEqual(['Counterstrike']);
		expect(balances(doc).karma).toBe(start - 7);
		const artEntry = doc.expenses.findIndex((e) => e.undo?.kind === 'AddMartialArt');
		doc = applyCareerCommand(doc, { type: 'undoExpense', index: artEntry }, ctx);
		expect(doc.martialArts).toHaveLength(0);
	});

	it('takes and buys off qualities with karma, doubled in play', () => {
		let doc = applyCareerCommand(
			mage(),
			{ type: 'addExpense', kind: 'Karma', amount: 60, reason: 'Run' },
			ctx
		);
		const start = balances(doc).karma;
		doc = applyCareerCommand(doc, { type: 'takeQuality', name: 'Toughness' }, ctx);
		expect(balances(doc).karma).toBe(start - 18);
		expect(doc.expenses.at(-1)).toMatchObject({
			reason: 'Add positive quality Toughness',
			undo: { kind: 'AddQuality' }
		});
		// A negative quality gives no karma in play.
		doc = applyCareerCommand(doc, { type: 'takeQuality', name: 'Bad Luck' }, ctx);
		expect(balances(doc).karma).toBe(start - 18);
		const bad = doc.qualities.find((q) => q.name === 'Bad Luck')!;
		expect(upgradeCosts(doc, sheetOf(doc), rules).buyOff).toEqual({ [bad.id]: 24 });
		// Buying it off costs twice its karma; removing goes through removeItem too.
		doc = applyCareerCommand(doc, { type: 'removeItem', kind: 'quality', id: bad.id }, ctx);
		expect(balances(doc).karma).toBe(start - 42);
		expect(doc.expenses.at(-1)).toMatchObject({
			reason: 'Buy off Bad Luck',
			undo: { kind: 'RemoveQuality', objectId: bad.sourceId }
		});
		// Undoing the buy-off brings the quality back and the karma with it.
		doc = applyCareerCommand(doc, { type: 'undoExpense', index: doc.expenses.length - 1 }, ctx);
		expect(doc.qualities.some((q) => q.name === 'Bad Luck')).toBe(true);
		expect(balances(doc).karma).toBe(start - 18);
		// Removing a positive quality refunds nothing unless it says so.
		const tough = doc.qualities.find((q) => q.name === 'Toughness')!;
		const before = doc.expenses.length;
		doc = applyCareerCommand(doc, { type: 'removeQuality', id: tough.id }, ctx);
		expect(doc.expenses).toHaveLength(before);
		// Latent Dracomorphosis refunds its karma when it is swapped out.
		doc = applyCareerCommand(doc, { type: 'takeQuality', name: 'Latent Dracomorphosis' }, ctx);
		expect(balances(doc).karma).toBe(start - 28);
		const latent = doc.qualities.find((q) => q.name === 'Latent Dracomorphosis')!;
		doc = applyCareerCommand(doc, { type: 'removeQuality', id: latent.id }, ctx);
		expect(balances(doc).karma).toBe(start - 18);
		expect(doc.expenses.at(-1)).toMatchObject({
			reason: 'Swap Latent Dracomorphosis',
			refund: true
		});
		// Metatype qualities stay.
		const meta = { ...doc, qualities: [{ ...bad, origin: 'Metatype' }] };
		expect(() => applyCareerCommand(meta, { type: 'removeQuality', id: bad.id }, ctx)).toThrow(
			'Bad Luck comes with something else and cannot be removed.'
		);
		// Undo of an entry whose quality is gone from the rules is refused.
		const gone = {
			...doc,
			expenses: [
				...doc.expenses,
				{ ...doc.expenses.at(-1)!, undo: { kind: 'RemoveQuality', objectId: 'nope' } }
			]
		};
		expect(() =>
			applyCareerCommand(gone, { type: 'undoExpense', index: gone.expenses.length - 1 }, ctx)
		).toThrow(CommandError);
	});

	it('lets karma go below zero when told to, and nuyen never', () => {
		const doc = mage();
		const { karma } = balances(doc);
		const raise = { type: 'improveAttribute', abbrev: 'BOD' } as const;
		const broke = applyCareerCommand(
			doc,
			{ type: 'addExpense', kind: 'Karma', amount: -karma, reason: 'Gone' },
			ctx
		);
		expect(() => applyCareerCommand(broke, raise, ctx)).toThrow('Not enough karma');
		const owing = applyCareerCommand(broke, raise, { ...ctx, debt: true });
		expect(balances(owing).karma).toBeLessThan(0);
		// What is free can still be had.
		expect(
			applyCareerCommand(owing, { type: 'takeQuality', name: 'Bad Luck' }, ctx).qualities.length
		).toBe(owing.qualities.length + 1);
		const poor = { ...ctx, debt: true };
		expect(() =>
			applyCareerCommand(
				{ ...owing, expenses: owing.expenses.filter((e) => e.type === 'Karma') },
				{ type: 'buy', item: { type: 'addItem', kind: 'gear', name: 'Medkit', rating: 6 } },
				poor
			)
		).toThrow('Not enough nuyen');
	});

	it('pays lifestyle months and refuses edits that would cost nuyen', () => {
		let doc = applyCareerCommand(
			mage(),
			{ type: 'addExpense', kind: 'Nuyen', amount: 10000, reason: 'Run' },
			ctx
		);
		doc = applyCareerCommand(
			doc,
			{ type: 'buy', item: { type: 'addItem', kind: 'lifestyle', name: 'Low' } },
			ctx
		);
		const low = doc.lifestyles.at(-1)!;
		const start = balances(doc).nuyen;
		doc = applyCareerCommand(doc, { type: 'payLifestyle', id: low.id }, ctx);
		expect(balances(doc).nuyen).toBe(start - 2000);
		expect(doc.lifestyles.at(-1)!.months).toBe(2);
		expect(doc.expenses.at(-1)).toMatchObject({
			reason: 'Lifestyle Low',
			undo: { kind: 'IncreaseLifestyle', objectId: low.id }
		});
		expect(() =>
			applyCareerCommand(doc, { type: 'updateItem', kind: 'lifestyle', id: low.id, months: 5 }, ctx)
		).toThrow('Pay for another month from the lifestyle instead.');
		// Fewer months or a note cost nothing.
		expect(
			applyCareerCommand(
				doc,
				{ type: 'updateItem', kind: 'lifestyle', id: low.id, months: 1 },
				ctx
			).lifestyles.at(-1)!.months
		).toBe(1);
		doc = applyCareerCommand(
			doc,
			{ type: 'buy', item: { type: 'addItem', kind: 'gear', name: 'Medkit', rating: 1 } },
			ctx
		);
		const kit = doc.gear.at(-1)!;
		expect(() =>
			applyCareerCommand(doc, { type: 'updateItem', kind: 'gear', id: kit.id, rating: 6 }, ctx)
		).toThrow('That would cost nuyen; buy it instead.');
		expect(() => applyCareerCommand(doc, { type: 'payLifestyle', id: 'nope' }, ctx)).toThrow(
			CommandError
		);
		const pay = doc.expenses.findIndex((e) => e.undo?.kind === 'IncreaseLifestyle');
		doc = applyCareerCommand(doc, { type: 'undoExpense', index: pay }, ctx);
		expect(doc.lifestyles.at(-1)!.months).toBe(1);
		expect(() =>
			applyCareerCommand(doc, { type: 'payLifestyle', id: low.id, count: 100_000 }, ctx)
		).toThrow('further ahead');
		// Several at once are one entry, and undone together.
		const once = applyCareerCommand(doc, { type: 'payLifestyle', id: low.id, count: 3 }, ctx);
		expect(once.lifestyles.at(-1)!.months).toBe(4);
		expect(once.expenses.at(-1)).toMatchObject({ amount: -6000, undo: { qty: 3 } });
		const undone = applyCareerCommand(
			once,
			{ type: 'undoExpense', index: once.expenses.length - 1 },
			ctx
		);
		expect(undone.lifestyles.at(-1)!.months).toBe(1);
		expect(balances(undone).nuyen).toBe(balances(doc).nuyen);
		for (const count of [0, 1.5])
			expect(() =>
				applyCareerCommand(doc, { type: 'payLifestyle', id: low.id, count }, ctx)
			).toThrow('1 or more');
		// Months cannot go below one.
		const again = {
			...doc,
			expenses: [
				...doc.expenses,
				{ ...doc.expenses[pay]!, undo: { kind: 'IncreaseLifestyle', objectId: low.id } }
			]
		};
		expect(() =>
			applyCareerCommand(again, { type: 'undoExpense', index: again.expenses.length - 1 }, ctx)
		).toThrow(CommandError);
	});

	it('adds metamagics to a grade, the second one for karma, and stops grades at Magic', () => {
		let doc = applyCareerCommands(
			mage(),
			[{ type: 'addExpense', kind: 'Karma', amount: 1000, reason: 'Run' }, { type: 'initiate' }],
			ctx
		);
		const grade = doc.initiationGrades[0]!;
		const start = balances(doc).karma;
		const learn = (name: string) =>
			(doc = applyCareerCommand(doc, { type: 'learnMetamagic', name, parentId: grade.id }, ctx));
		learn('Improved Astral Form');
		expect(balances(doc).karma).toBe(start);
		// Arts cost nothing.
		doc = applyCareerCommand(
			doc,
			{ type: 'learnMetamagic', name: 'Centering', parentId: grade.id, art: true },
			ctx
		);
		expect(doc.arts.map((a) => a.name)).toEqual(['Centering']);
		expect(balances(doc).karma).toBe(start);
		learn('Noble Sacrifice');
		expect(balances(doc).karma).toBe(start - 15);
		expect(doc.expenses.at(-1)).toMatchObject({
			reason: 'Metamagic Noble Sacrifice',
			undo: { kind: 'AddMetamagic' }
		});
		doc = applyCareerCommand(doc, { type: 'undoExpense', index: doc.expenses.length - 1 }, ctx);
		expect(doc.metamagics.map((m) => m.name)).toEqual(['Improved Astral Form']);
		// Creation-only grade commands are refused in play.
		expect(() => applyCareerCommand(doc, { type: 'addInitiationGrade' }, ctx)).toThrow(
			CommandError
		);
		const magic = sheetOf(doc).specialAttributes.find((a) => a.abbrev === 'MAG')!.value;
		for (let g = 2; g <= magic; g++) doc = applyCareerCommand(doc, { type: 'initiate' }, ctx);
		expect(() => applyCareerCommand(doc, { type: 'initiate' }, ctx)).toThrow(
			`Grade ${magic + 1} would be higher than MAG ${magic}.`
		);
	});

	it('learns specializations for karma, doubled by Uneducated for academic skills', () => {
		let doc = applyCareerCommand(
			mage(),
			{ type: 'addExpense', kind: 'Karma', amount: 60, reason: 'Run' },
			ctx
		);
		const theory = doc.knowledgeSkills.find((s) => s.name === 'Magic Theory')!;
		expect(() =>
			applyCareerCommand(
				doc,
				{ type: 'learnSpecialization', skill: theory.id, name: 'Hermetic' },
				ctx
			)
		).toThrow('Raise Magic Theory before specializing.');
		doc = applyCareerCommand(doc, { type: 'improveKnowledgeSkill', id: theory.id }, ctx);
		const start = balances(doc).karma;
		doc = applyCareerCommand(
			doc,
			{ type: 'learnSpecialization', skill: 'Spellcasting', name: 'Combat' },
			ctx
		);
		expect(balances(doc).karma).toBe(start - 7);
		expect(doc.expenses.at(-1)).toMatchObject({
			reason: 'Learn specialization Spellcasting (Combat)',
			undo: { kind: 'AddSpecialization', objectId: 'Spellcasting', extra: 'Combat' }
		});
		expect(() =>
			applyCareerCommand(
				doc,
				{ type: 'learnSpecialization', skill: 'Spellcasting', name: 'Combat' },
				ctx
			)
		).toThrow('Spellcasting already has Combat.');
		// Uneducated doubles academic specializations.
		const uneducated = applyCommand(
			doc,
			{ type: 'addItem', kind: 'quality', name: 'Uneducated' },
			ctx
		);
		expect(upgradeCosts(uneducated, sheetOf(uneducated), rules).specializations).toMatchObject({
			Spellcasting: 7,
			[theory.id]: 14
		});
		const after = applyCareerCommand(
			uneducated,
			{ type: 'learnSpecialization', skill: theory.id, name: 'Hermetic' },
			ctx
		);
		expect(balances(after).karma).toBe(start - 7 - 14);
		// Undo takes the specialization back.
		doc = applyCareerCommand(doc, { type: 'undoExpense', index: doc.expenses.length - 1 }, ctx);
		expect(doc.skills.find((s) => s.name === 'Spellcasting')!.specializations).toEqual([]);
		expect(balances(doc).karma).toBe(start);
		const again = { ...doc, expenses: [...doc.expenses, after.expenses.at(-1)!] };
		expect(() =>
			applyCareerCommand(again, { type: 'undoExpense', index: again.expenses.length - 1 }, ctx)
		).toThrow(CommandError);
	});

	it('sells items for a share of what they cost, contents included', () => {
		let doc = applyCareerCommands(
			mage(),
			[
				{ type: 'buy', item: { type: 'addItem', kind: 'armor', name: 'Armor Jacket' } },
				{ type: 'buy', item: { type: 'addItem', kind: 'weapon', name: 'Ares Predator V' } }
			],
			ctx
		);
		const gun = doc.weapons.at(-1)!;
		doc = applyCareerCommand(
			doc,
			{
				type: 'buy',
				item: { type: 'addItem', kind: 'accessory', name: 'Imaging Scope', parentId: gun.id }
			},
			ctx
		);
		const start = balances(doc).nuyen;
		const jacket = doc.armor.at(-1)!;
		doc = applyCareerCommand(doc, { type: 'sell', kind: 'armor', id: jacket.id }, ctx);
		expect(balances(doc).nuyen).toBe(start + 500);
		expect(doc.expenses.at(-1)).toMatchObject({ amount: 500, reason: 'Sold Armor Jacket' });
		expect(doc.armor.some((a) => a.id === jacket.id)).toBe(false);
		// At full price the scope's cost comes back with the gun.
		const paid = (name: string) =>
			-doc.expenses.find((e) => e.reason === `Purchased ${name}`)!.amount;
		const both = paid('Ares Predator V') + paid('Imaging Scope');
		doc = applyCareerCommand(doc, { type: 'sell', kind: 'weapon', id: gun.id, percent: 100 }, ctx);
		expect(balances(doc).nuyen).toBe(start + 500 + both);
		for (const bad of [
			{ type: 'sell', kind: 'lifestyle', id: doc.lifestyles[0]!.id },
			{ type: 'sell', kind: 'weapon', id: 'gone' },
			{ type: 'sell', kind: 'armor', id: 'x', percent: -1 }
		] as AnyCommand[])
			expect(() => applyCareerCommand(doc, bad, ctx)).toThrow(CommandError);
	});

	it('lets mystic adepts buy power points with karma', () => {
		expect(() => applyCareerCommand(mage(), { type: 'buyPowerPoint' }, ctx)).toThrow(
			'Only mystic adepts buy power points.'
		);
		let doc: Character = {
			...mage(),
			adept: true,
			expenses: [
				...mage().expenses,
				{ date: '', amount: 100, reason: 'Run', type: 'Karma', refund: false }
			]
		};
		const start = balances(doc).karma;
		doc = applyCareerCommand(doc, { type: 'buyPowerPoint' }, ctx);
		expect(doc.magSplitAdept).toBe(1);
		expect(balances(doc).karma).toBe(start - 5);
		expect(upgradeCosts(doc, sheetOf(doc), rules).powerPoint).toBe(5);
		doc = applyCareerCommand(doc, { type: 'undoExpense', index: doc.expenses.length - 1 }, ctx);
		expect(doc.magSplitAdept).toBe(0);
		const mag = sheetOf(doc).specialAttributes.find((a) => a.abbrev === 'MAG')!.value;
		const full = { ...doc, magSplitAdept: mag };
		expect(() => applyCareerCommand(full, { type: 'buyPowerPoint' }, ctx)).toThrow(
			`Power points cannot pass MAG ${mag}.`
		);
		const undo = {
			...doc,
			expenses: [
				...doc.expenses,
				{
					date: '',
					amount: -5,
					reason: 'x',
					type: 'Karma' as const,
					refund: false,
					undo: { kind: 'AddPowerPoint', objectId: '' }
				}
			]
		};
		expect(() =>
			applyCareerCommand(undo, { type: 'undoExpense', index: undo.expenses.length - 1 }, ctx)
		).toThrow(CommandError);
	});

	it('buys off a discounted quality at its discounted karma', () => {
		const doc = applyCommand(mage(), { type: 'addItem', kind: 'quality', name: 'Blind' }, ctx);
		const blind = doc.qualities.find((q) => q.name === 'Blind')!;
		expect(upgradeCosts(doc, sheetOf(doc), rules).buyOff[blind.id]).toBe(10);
	});

	it('registers no more sprites in play than Logic (SR5 p. 256, errata)', () => {
		const techno = () => ({
			...applyCommands(
				newCharacter({
					buildMethod: 'Karma',
					metatype: { name: 'Human', category: 'Metahuman' }
				}),
				[
					{ type: 'addItem', kind: 'quality', name: 'Technomancer' },
					{ type: 'setAttribute', abbrev: 'LOG', karma: 1 }
				],
				ctx
			),
			created: true
		});
		const add: AnyCommand = { type: 'addSpirit', name: 'Crack Sprite', force: 1, services: 1 };
		const full = applyCareerCommands(techno(), [add, add], ctx);
		expect(full.spirits).toHaveLength(2);
		expect(() => applyCareerCommand(full, add, ctx)).toThrow(
			'Logic 2 allows no more than 2 registered sprites.'
		);
		const { id } = full.spirits[0]!;
		const freed = applyCareerCommand(full, { type: 'removeSpirit', id }, ctx);
		expect(applyCareerCommand(freed, add, ctx).spirits).toHaveLength(2);

		// A ruleset with a rule of its own is left to the GM.
		const bundle = dataBundle();
		const settings = structuredClone(bundle.files['settings.xml']!.settings!);
		for (const { node } of settings)
			for (const c of node.c ?? []) if (c.n === 'registeredspriteexpression') c.t = '{LOG} * 2';
		const files = { ...bundle.files, 'settings.xml': { settings } };
		const custom = { ...ctx, rules: new RulesIndex({ ...bundle, files } as typeof bundle) };
		expect(applyCareerCommand(full, add, custom).spirits).toHaveLength(3);
	});
});
