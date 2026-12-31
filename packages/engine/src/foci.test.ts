// SPDX-License-Identifier: GPL-3.0-or-later
import { RulesIndex } from '@chummer/data';
import { describe, expect, it } from 'vitest';
import { checkBuild } from './build.ts';
import { applyCareerCommands, balances } from './career.ts';
import { newCharacter, type Character, type Gear } from './character.ts';
import { collectImprovements } from './collect.ts';
import { applyCommands, CommandError, type Command } from './commands.ts';
import { spiritOptions } from './spirits.ts';
import { activeFoci, activeFocusForce, focusBindingKarma, spiritKarma } from './foci.ts';
import type { Improvement } from './improvement.ts';
import { buildSheet } from './sheet.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

const gear = (name: string, rating: number) => ({ name, rating }) as Gear;

describe('focus and spirit karma', () => {
	const mult = { 'Power Focus': 6, 'Weapon Focus': 3, 'Spellcasting Focus': 2 };
	it('multiplies the rating by the focus type, less for individualized foci', () => {
		expect(focusBindingKarma(gear('Power Focus', 2), mult)).toBe(12);
		expect(focusBindingKarma(gear('Spellcasting Focus (Combat)', 3), mult)).toBe(6);
		expect(focusBindingKarma(gear('Weapon Focus, Individualized, Complete', 2), mult)).toBe(4);
		expect(focusBindingKarma(gear('Weapon Focus, Individualized, Partial', 2), mult)).toBe(5);
		expect(focusBindingKarma(gear('Mystery Focus', 4), mult)).toBe(4);
	});
	it('applies focus binding improvements, matching a target against the extra', () => {
		const imp = (type: string, value: number, target = '', enabled = true) =>
			({ type, improvedName: 'Power Focus', value, target, enabled }) as Improvement;
		const focus = { ...gear('Power Focus', 2), extra: 'Agility' } as Gear;
		expect(focusBindingKarma(focus, mult, [imp('FocusBindingKarmaCost', -2)])).toBe(10);
		expect(focusBindingKarma(focus, mult, [imp('FocusBindingKarmaMultiplier', -1)])).toBe(10);
		expect(
			focusBindingKarma(focus, mult, [imp('FocusBindingKarmaCost', -2, 'Agility, Body')])
		).toBe(10);
		expect(focusBindingKarma(focus, mult, [imp('FocusBindingKarmaCost', -2, 'Logic')])).toBe(12);
		expect(focusBindingKarma(focus, mult, [imp('FocusBindingKarmaCost', -2, '', false)])).toBe(12);
		expect(
			focusBindingKarma(gear('Power Focus', 2), mult, [imp('FocusBindingKarmaCost', -2, 'Agility')])
		).toBe(12);
		expect(
			focusBindingKarma(gear('Weapon Focus', 2), mult, [imp('FocusBindingKarmaCost', -2)])
		).toBe(6);
	});
	it('charges services, and Force for fettered spirits', () => {
		const doc = {
			spirits: [
				{ kind: 'Spirit', services: 3, force: 4, fettered: true },
				{ kind: 'Spirit', services: 2, force: 4, fettered: false },
				{ kind: 'Sprite', services: 2, force: 3, fettered: true }
			]
		} as unknown as Character;
		expect(spiritKarma(doc, { spirit: 1, spiritFettering: 3 })).toEqual({
			spirits: 17,
			sprites: 2
		});
	});
});

describe.skipIf(!haveCharacters)('spirits and foci in the builder', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `f-${++n}` };
	const human = { name: 'Human', category: 'Metahuman' };
	const check = (doc: Character) => {
		const improvements = collectImprovements(doc, rules).improvements;
		return checkBuild(doc, {
			rules,
			improvements,
			sheet: buildSheet(doc, { rules, improvements })
		});
	};
	const mage = (more: Command[] = []) =>
		applyCommands(
			newCharacter({ buildMethod: 'Karma', metatype: human }),
			[
				{ type: 'addItem', kind: 'quality', name: 'Magician' },
				{ type: 'setTradition', name: 'Hermetic' },
				...more
			],
			ctx
		);

	it('binds the tradition spirits, with karma and limits', () => {
		expect(spiritOptions(mage(), rules)).toEqual({
			kind: 'Spirit',
			names: [
				'Spirit of Fire',
				'Spirit of Air',
				'Spirit of Man',
				'Spirit of Water',
				'Spirit of Earth'
			],
			custom: []
		});
		expect(() =>
			mage([{ type: 'addSpirit', name: 'Spirit of Beasts', force: 1, services: 1 }])
		).toThrow(CommandError);
		let doc = mage([
			{ type: 'addSpirit', name: 'Spirit of Fire', force: 3, services: 2, fettered: true }
		]);
		const id = doc.spirits[0]!.id;
		let build = check(doc);
		expect(build.karmaSpent).toContainEqual({ label: 'Spirits', karma: 2 + 3 * 3 });
		// MAG 1 at the start: Force 3 is too much.
		expect(build.problems.join()).toContain('Spirit of Fire has Force 3, more than MAG 1.');
		doc = applyCommands(
			doc,
			[{ type: 'updateSpirit', id, force: 1, fettered: false, services: 4 }],
			ctx
		);
		build = check(doc);
		expect(build.karmaSpent).toContainEqual({ label: 'Spirits', karma: 4 });
		expect(build.problems.join()).not.toContain('Force');
		expect(() => applyCommands(doc, [{ type: 'updateSpirit', id: 'nope' }], ctx)).toThrow(
			CommandError
		);
		doc = applyCommands(doc, [{ type: 'updateSpirit', id, linkedCharacter: 'char-1' }], ctx);
		expect(doc.spirits[0]!.linkedCharacter).toBe('char-1');
		doc = applyCommands(doc, [{ type: 'updateSpirit', id, linkedCharacter: null }], ctx);
		expect(doc.spirits[0]!.linkedCharacter).toBeUndefined();
		expect(() =>
			applyCommands(doc, [{ type: 'updateSpirit', id, linkedCharacter: '../x' }], ctx)
		).toThrow('not a character id');
		doc = applyCommands(doc, [{ type: 'removeSpirit', id }], ctx);
		expect(doc.spirits).toEqual([]);
	});

	it('lists sprites for technomancers and counts them against CHA', () => {
		const techno = applyCommands(
			newCharacter({ buildMethod: 'Karma', metatype: human }),
			[{ type: 'addItem', kind: 'quality', name: 'Technomancer' }],
			ctx
		);
		const options = spiritOptions(techno, rules);
		expect(options.kind).toBe('Sprite');
		expect(options.names).toContain('Crack Sprite');
		const add: Command = { type: 'addSpirit', name: 'Crack Sprite', force: 1, services: 1 };
		const doc = applyCommands(techno, [add, add], ctx);
		const build = check(doc);
		expect(build.karmaSpent).toContainEqual({ label: 'Sprites', karma: 2 });
		expect(build.problems.join()).toContain('2 registered sprites, more than CHA 1 allows.');
	});

	it('bonds foci, charges karma and unbonds when the gear goes', () => {
		let doc = mage([{ type: 'addItem', kind: 'gear', name: 'Power Focus', rating: 2 }]);
		const focus = doc.gear[0]!;
		expect(() => applyCommands(doc, [{ type: 'bondFocus', gearId: 'nope' }], ctx)).toThrow(
			'Only a focus can be bonded.'
		);
		doc = applyCommands(doc, [{ type: 'bondFocus', gearId: focus.id }], ctx);
		expect(doc.gear[0]!.bonded).toBe(true);
		expect(() => applyCommands(doc, [{ type: 'bondFocus', gearId: focus.id }], ctx)).toThrow(
			'Power Focus is bonded.'
		);
		expect(check(doc).karmaSpent).toContainEqual({ label: 'Foci', karma: 12 });
		const unbonded = applyCommands(doc, [{ type: 'unbondFocus', gearId: focus.id }], ctx);
		expect(unbonded.foci).toEqual([]);
		expect(unbonded.gear[0]!.bonded).toBe(false);
		doc = applyCommands(doc, [{ type: 'removeItem', kind: 'gear', id: focus.id }], ctx);
		expect(doc.foci).toEqual([]);
	});

	it('stacks foci, bonds the stack for the sum of their karma, and applies them', () => {
		let doc = mage([
			{ type: 'addItem', kind: 'gear', name: 'Power Focus', rating: 2 },
			{ type: 'addItem', kind: 'gear', name: 'Masking Focus', rating: 3 },
			{ type: 'addItem', kind: 'gear', name: 'Power Focus', rating: 5 }
		]);
		const [power, masking, big] = doc.gear;
		const nuyenBefore = check(doc).pools.nuyen.used;
		const stack = (ids: string[]) =>
			applyCommands(doc, [{ type: 'createStackedFocus', gearIds: ids }], ctx);
		expect(() => stack([power!.id])).toThrow('A stacked focus needs at least two foci.');
		expect(() => stack([power!.id, big!.id])).toThrow('may not pass 6');
		expect(() => stack([power!.id, 'nope'])).toThrow(CommandError);
		doc = stack([power!.id, masking!.id]);
		expect(doc.gear.map((g) => g.name)).toEqual([
			'Power Focus',
			'Stacked Focus: Power Focus, Masking Focus'
		]);
		expect(doc.stackedFoci[0]!.gear.map((g) => g.rating)).toEqual([2, 3]);
		// The foci still cost what they did.
		expect(check(doc).pools.nuyen.used).toBe(nuyenBefore);
		const id = doc.stackedFoci[0]!.id;
		const before = collectImprovements(doc, rules).improvements.length;
		doc = applyCommands(doc, [{ type: 'bondStackedFocus', id }], ctx);
		// Power Focus 2 x 6 + Masking Focus 3 x 3.
		expect(check(doc).karmaSpent).toContainEqual({ label: 'Foci', karma: 21 });
		const imps = collectImprovements(doc, rules).improvements;
		expect(imps.length).toBeGreaterThan(before);
		expect(imps.some((i) => i.source === 'StackedFocus' && i.sourceName === id)).toBe(true);
		expect(() => applyCommands(doc, [{ type: 'bondStackedFocus', id }], ctx)).toThrow(CommandError);
		expect(
			applyCommands(doc, [{ type: 'unbondStackedFocus', id }], ctx).stackedFoci[0]!.bonded
		).toBe(false);
		doc = applyCommands(
			doc,
			[{ type: 'removeItem', kind: 'gear', id: doc.stackedFoci[0]!.gearId }],
			ctx
		);
		expect(doc.stackedFoci).toEqual([]);
	});

	it('charges karma for bonding a stack in career mode, and undoes it once', () => {
		let doc = mage([
			{ type: 'addItem', kind: 'gear', name: 'Power Focus', rating: 2 },
			{ type: 'addItem', kind: 'gear', name: 'Masking Focus', rating: 3 }
		]);
		doc = applyCommands(
			doc,
			[{ type: 'createStackedFocus', gearIds: doc.gear.map((g) => g.id) }],
			ctx
		);
		const { id } = doc.stackedFoci[0]!;
		const bond = { type: 'bondStackedFocus', id } as const;
		const career = { ...doc, created: true };
		expect(() => applyCareerCommands(career, [bond], ctx)).toThrow(CommandError);

		const paid = applyCareerCommands(
			career,
			[{ type: 'addExpense', kind: 'Karma', amount: 30, reason: 'Run' }, bond],
			ctx
		);
		expect(balances(paid).karma - balances(career).karma).toBe(30 - 21);
		expect(paid.stackedFoci[0]!.bonded).toBe(true);
		const index = paid.expenses.findIndex((e) => e.undo?.kind === 'BindStackedFocus');
		expect(paid.expenses[index]!.reason).toBe('Bond Stacked Focus: Power Focus, Masking Focus');

		const undone = applyCareerCommands(paid, [{ type: 'undoExpense', index }], ctx);
		expect(balances(undone).karma - balances(career).karma).toBe(30);
		expect(undone.stackedFoci[0]!.bonded).toBe(false);
		// Unbonded by hand first: there is nothing left to give the karma back for.
		const byHand = applyCareerCommands(paid, [{ type: 'unbondStackedFocus', id }], ctx);
		expect(() => applyCareerCommands(byHand, [{ type: 'undoExpense', index }], ctx)).toThrow(
			'cannot be undone here'
		);
	});

	/** A magician with Magic 6 and these foci in use. */
	const withFoci = (foci: [string, number, string?][], more: Partial<Character> = {}) => {
		const skills = [
			'Spellcasting',
			'Alchemy',
			'Summoning',
			'Binding',
			'Banishing',
			'Counterspelling',
			'Ritual Spellcasting'
		].map((name) => ({ id: name, sourceId: '', name, base: 4, karma: 0, specializations: [] }));
		const doc = newCharacter({
			buildMethod: 'Priority',
			metatype: human,
			magEnabled: true,
			magician: true,
			created: true,
			tradition: { name: 'Hermetic', drain: '{WIL} + {LOG}' },
			attributes: {
				MAG: { base: 5, karma: 0 },
				WIL: { base: 3, karma: 0 },
				LOG: { base: 3, karma: 0 }
			},
			skills,
			gear: foci.map(([name, rating, extra], i) => ({
				id: `g${i}`,
				sourceId: '',
				name,
				rating,
				extra,
				category: 'Foci',
				equipped: true,
				bonded: true
			})),
			...more
		} as never);
		const { improvements } = collectImprovements(doc, rules);
		return { doc, sheet: buildSheet(doc, { rules, improvements }) };
	};
	const skillPool = (s: ReturnType<typeof withFoci>['sheet'], name: string) =>
		s.skills.find((x) => x.name === name)!.pool;
	const rollOf = (s: ReturnType<typeof withFoci>['sheet'], name: string) =>
		s.actions.find((a) => a.name.startsWith(name))!.rolls[0]!;
	const addsUp = (parts: { value: number }[]) => parts.reduce((n, p) => n + p.value, 0);

	it('counts only the best focus in a skill', () => {
		const { sheet } = withFoci([
			['Power Focus', 2],
			['Power Focus', 1],
			['Alchemical Focus', 3]
		]);
		expect(skillPool(sheet, 'Summoning')).toBe(6 + 4 + 2);
		expect(skillPool(sheet, 'Alchemy')).toBe(6 + 4 + 3);
		const alchemy = sheet.skills.find((s) => s.name === 'Alchemy')!;
		expect(addsUp(alchemy.breakdown)).toBe(13);
		expect(alchemy.breakdown).not.toContainEqual({ label: 'Power Focus', value: 2 });
	});

	it('counts a power focus or the spellcasting focus of the category, not both', () => {
		const spells = ['Manabolt', 'Heal', 'Ward', 'Prodigal Spell'].map((name) => ({
			id: name,
			name
		}));
		const poolsWith = (power: number) => {
			const { sheet } = withFoci(
				[
					['Power Focus', power],
					['Spellcasting Focus, Combat', 3],
					['Ritual Spellcasting Focus, Health', 4]
				],
				{ spells } as never
			);
			for (const s of sheet.magic!.spells) expect(addsUp(s.breakdown)).toBe(s.pool);
			return sheet.magic!.spells;
		};
		expect(poolsWith(2).map((s) => s.pool)).toEqual([13, 12, 14, 12]);
		expect(poolsWith(5).map((s) => s.pool)).toEqual([15, 15, 15, 15]);
		// A spellcasting focus does not help a preparation.
		const { sheet } = withFoci([['Spellcasting Focus, Combat', 3]], {
			spells: [{ id: 'p', name: 'Manabolt', alchemical: true }]
		} as never);
		expect(sheet.magic!.spells[0]!.pool).toBe(10);
		// Only the player knows the category of the spell in a ritual.
		expect(poolsWith(2)[3]!.foci).toEqual([
			{ name: 'Ritual Spellcasting Focus (Health) instead of the other', dice: 2 }
		]);
		expect(poolsWith(5)[3]!.foci).toBeUndefined();
	});

	it('offers the foci for some spirits or spells, and raises the limit for banishing', () => {
		const { sheet } = withFoci([
			['Summoning Focus', 3, 'Combat'],
			['Summoning Focus, Individualized, Partial', 2, 'Combat'],
			['Binding Focus', 2, 'Spirit of Beasts'],
			['Banishing Focus', 4],
			['Counterspelling Focus, Health', 1]
		]);
		expect(rollOf(sheet, 'Summoning')).toMatchObject({
			pool: 10,
			foci: [{ name: 'Summoning Focus (Spirit of Fire)', dice: 3 }]
		});
		expect(rollOf(sheet, 'Binding').foci).toEqual([
			{ name: 'Binding Focus (Spirit of Beasts)', dice: 2 }
		]);
		expect(rollOf(sheet, 'Banish').foci).toEqual([{ name: 'Banishing Focus', dice: 0, limit: 4 }]);
		expect(rollOf(sheet, 'Dispelling').foci).toEqual([
			{ name: 'Counterspelling Focus (Health)', dice: 1 }
		]);
		expect(rollOf(sheet, 'Alchemy').foci).toBeUndefined();
	});

	const grades = [1, 2].map((grade) => ({ id: `i${grade}`, grade }));
	const knows = (name: string) =>
		({ initiationGrades: grades, metamagics: [{ id: 'm', name }] }) as never;

	it('adds the initiate grade and a centering focus to drain, with Centering only', () => {
		const foci: [string, number][] = [['Centering Focus', 3]];
		expect(withFoci(foci).sheet.magic!.drainPool).toBe(8);
		expect(withFoci([], knows('Centering')).sheet.magic!.drainPool).toBe(10);
		const { sheet } = withFoci(foci, knows('Centering'));
		expect(sheet.magic!.drainPool).toBe(13);
		expect(sheet.formulas.drain![0]!.parts.slice(-2)).toEqual([
			{ label: 'Centering', value: 2 },
			{ label: 'Centering Focus', value: 3 }
		]);
	});

	it('adds Shielding and the fitting counterspelling focus to spell defense', () => {
		const { sheet } = withFoci(
			[
				['Power Focus', 1],
				['Counterspelling Focus, Combat', 3]
			],
			knows('Shielding')
		);
		const dice = (id: string) =>
			sheet.defenses.resist.find((t) => t.id === id)!.spellDefense?.total;
		expect(dice('direct-mana')).toBe(4 + 2 + 3);
		expect(dice('decrease-BOD')).toBe(4 + 2 + 1);
		expect(dice('fire')).toBeUndefined();
		// Not for any other use of Counterspelling.
		expect(rollOf(sheet, 'Dispelling').pool).toBe(6 + 4 + 1);
		const untrained = withFoci([], { ...(knows('Shielding') as object), skills: [] });
		expect(untrained.sheet.defenses.resist.some((t) => t.spellDefense)).toBe(false);
	});

	it('leaves out foci that are not in use, and finds them wherever they are worn', () => {
		const focus = (id: string, more = {}) => ({
			id,
			name: 'Centering Focus',
			category: 'Foci',
			rating: 1,
			equipped: true,
			bonded: true,
			children: [],
			...more
		});
		const doc = {
			gear: [
				focus('a', { equipped: false, children: [focus('b')] }),
				focus('c', { bonded: false }),
				{ id: 'stack', name: 'Stacked Focus', equipped: true, children: [], rating: 0 },
				{ id: 'home', name: 'Stacked Focus', equipped: false, children: [], rating: 0 },
				// Bonded or not, only a focus is one.
				focus('i', { name: 'Medkit', category: 'Tools', rating: 6 })
			],
			armor: [
				{ equipped: true, gear: [focus('d', { rating: 2 })] },
				{ equipped: false, gear: [focus('e')] }
			],
			cyberware: [{ gear: [], children: [{ gear: [focus('f', { rating: 3 })], children: [] }] }],
			stackedFoci: [
				{ gearId: 'stack', bonded: true, gear: [focus('g', { rating: 4 })] },
				{ gearId: 'stack', bonded: false, gear: [focus('h')] },
				{ gearId: 'home', bonded: true, gear: [focus('j', { rating: 6 })] }
			]
		} as unknown as Character;
		expect(activeFoci(doc).map((f) => f.force)).toEqual([2, 3, 4]);
		expect(activeFocusForce(doc)).toBe(9);
	});

	it('limits bonded foci by Magic: their number, and in play five times it in Force', () => {
		const loose = (ratings: number[], mag: number) => {
			const { doc } = withFoci(
				ratings.map((r) => ['Masking Focus', r]),
				{ attributes: { MAG: { base: mag - 1, karma: 0 } } } as never
			);
			for (const g of doc.gear) g.bonded = false;
			doc.expenses = [{ type: 'Karma', amount: 500, date: '', reason: '' }] as never;
			return doc;
		};
		const bond = (doc: Character) =>
			applyCareerCommands(
				doc,
				doc.gear.map((g) => ({ type: 'bondFocus' as const, gearId: g.id })),
				ctx
			);
		expect(bond(loose([1, 1], 2)).foci).toHaveLength(2);
		expect(() => bond(loose([1, 1, 1], 2))).toThrow('You can bond at most 2 foci (Magic).');
		expect(bond(loose([6, 4], 2)).foci).toHaveLength(2);
		expect(() => bond(loose([6, 5], 2))).toThrow('would be 11, more than 10 (Magic × 5).');

		// A stack is one focus, with the Force of all in it.
		const stacked = applyCommands(
			loose([3, 3, 5], 2),
			[{ type: 'createStackedFocus', gearIds: ['g0', 'g1'] }],
			ctx
		);
		const stack = { type: 'bondStackedFocus', id: stacked.stackedFoci[0]!.id } as const;
		expect(applyCareerCommands(stacked, [stack], ctx).stackedFoci[0]!.bonded).toBe(true);
		expect(() =>
			applyCareerCommands(stacked, [{ type: 'bondFocus', gearId: 'g2' }, stack], ctx)
		).toThrow('would be 11');

		const { doc } = withFoci([], { created: false } as never);
		const many = applyCommands(
			{ ...loose([1, 1, 1], 2), created: false } as Character,
			['g0', 'g1', 'g2'].map((gearId) => ({ type: 'bondFocus' as const, gearId })),
			ctx
		);
		expect(check(many).problems).toContain('3 bonded foci, more than 2 (Magic).');
		expect(check(doc).problems.join()).not.toContain('foci');
	});

	it('keeps a weapon focus on its own weapon, also with two of a name', () => {
		const knife: Command = { type: 'addItem', kind: 'weapon', name: 'Combat Knife' };
		const focusOn = (extra: string): Command => ({
			type: 'addItem',
			kind: 'gear',
			name: 'Weapon Focus',
			rating: 2,
			extra
		});
		const base = applyCommands(
			withFoci([], {
				skills: [{ sourceId: '', name: 'Blades', base: 3 }]
			} as never).doc,
			[knife, knife],
			ctx
		);
		const added = (doc: Character) => {
			for (const g of doc.gear) g.bonded = true;
			const { improvements } = collectImprovements(doc, rules);
			const bonuses = (list: Improvement[]) =>
				buildSheet(doc, { rules, improvements: list })
					.weapons.filter((w) => w.name === 'Combat Knife')
					.map((w) => w.pool);
			const plain = bonuses(improvements.filter((i) => i.type !== 'WeaponSpecificDice'));
			return bonuses(improvements).map((n, i) => n - plain[i]!);
		};
		const second = applyCommands(base, [focusOn('Combat Knife (2)')], ctx);
		expect(second.gear[0]).toMatchObject({ extra: 'Combat Knife', weaponId: base.weapons[1]!.id });
		expect(added(second)).toEqual([0, 2]);
		// It does not move to the other knife when its own is gone.
		const sold = applyCommands(
			second,
			[{ type: 'removeItem', kind: 'weapon', id: base.weapons[1]!.id }],
			ctx
		);
		expect(added(sold)).toEqual([0]);

		// A focus from before weapons were told apart has a name only.
		const byName = (doc: Character) => {
			for (const g of doc.gear) delete g.weaponId;
			return doc;
		};
		expect(added(byName(applyCommands(base, [focusOn('Combat Knife')], ctx)))).toEqual([2, 0]);
		const two = [focusOn('Combat Knife'), focusOn('Combat Knife')];
		expect(added(byName(applyCommands(base, two, ctx)))).toEqual([2, 2]);
	});
});
