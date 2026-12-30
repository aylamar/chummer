// SPDX-License-Identifier: GPL-3.0-or-later
import { newCharacter, type AnyCommand, type Character } from '@chummer/engine';
import { describe, expect, it } from 'vitest';
import { describeChange, type Moment } from './describe-change.ts';

const base = newCharacter({
	buildMethod: 'Karma',
	metatype: { name: 'Human', category: 'Metahuman' },
	identity: { name: 'Razor' },
	buildKarma: 800
});
const gear = { id: 'g1', name: 'Medkit', children: [{ id: 'g2', name: 'Refill' }] };
const doc = { ...base, gear: [gear] } as unknown as Character;
const say = (cmd: AnyCommand, spent = { karma: 0, nuyen: 0 }) =>
	describeChange(
		[cmd],
		{ doc, balances: { karma: 50, nuyen: 5000 } },
		{ doc: base, balances: { karma: 50 - spent.karma, nuyen: 5000 - spent.nuyen } }
	);

describe('describeChange', () => {
	it('names what was raised, bought or sold and for how much', () => {
		expect(say({ type: 'improveSkill', name: 'Influence' }, { karma: 10, nuyen: 0 })).toBe(
			'Raised Influence for 10 karma.'
		);
		expect(say({ type: 'improveAttribute', abbrev: 'AGI' }, { karma: 25, nuyen: 0 })).toBe(
			'Raised Agility for 25 karma.'
		);
		const item = { type: 'addItem', kind: 'gear', name: 'Ammo', qty: 20 } as const;
		expect(say({ type: 'buy', item }, { karma: 0, nuyen: 1200 })).toBe(
			'Bought 20 Ammo for 1,200¥.'
		);
		expect(say({ type: 'buy', item: { ...item, qty: 1 }, free: true })).toBe(
			'Bought Ammo for free.'
		);
		expect(say({ type: 'sell', kind: 'gear', id: 'g1' }, { karma: 0, nuyen: -225.5 })).toBe(
			'Sold Medkit for 225.5¥.'
		);
	});

	it('says what happened to the wishlist', () => {
		const wishlist = [
			{ id: 'w1', name: 'Doberman' },
			{ id: 'w2', name: 'Gecko Tips' }
		];
		const said = (cmd: AnyCommand, nuyen = 0, created = true) =>
			describeChange(
				[cmd],
				{ doc: { ...doc, wishlist } as never, balances: { karma: 0, nuyen } },
				{ doc, balances: created ? { karma: 0, nuyen: 0 } : undefined }
			);
		const item = { type: 'addItem', kind: 'vehicle', name: 'Doberman' } as const;
		expect(said({ type: 'addWish', item })).toBe('Added Doberman to the wishlist.');
		expect(said({ type: 'updateWish', id: 'w1', planned: true })).toBe('Put Doberman in the plan.');
		expect(said({ type: 'updateWish', id: 'w1', planned: false })).toBe(
			'Took Doberman out of the plan.'
		);
		expect(said({ type: 'updateWish', id: 'w1', rating: 2 })).toBe(
			'Changed Doberman on the wishlist.'
		);
		const arrives = '2077-05-03';
		expect(said({ type: 'order', item, arrives }, 5000)).toBe('Ordered Doberman for 5,000¥.');
		expect(said({ type: 'orderWish', id: 'w1', arrives }, 5000)).toBe(
			'Ordered Doberman for 5,000¥.'
		);
		expect(said({ type: 'updateOrder', id: 'w1', arrives })).toBe(
			'Doberman now arrives on May 3, 2077.'
		);
		expect(said({ type: 'receiveOrder', id: 'w1' })).toBe('Received Doberman.');
		expect(said({ type: 'cancelOrder', id: 'w1' })).toBe('Cancelled the order of Doberman.');
		expect(said({ type: 'removeWish', id: 'w1' })).toBe('Took Doberman off the wishlist.');
		expect(said({ type: 'buyWishes', ids: ['w1'] }, 5000)).toBe('Bought Doberman for 5,000¥.');
		expect(said({ type: 'buyWishes', ids: ['w1', 'w2'] })).toBe('Bought 2 things for free.');
		expect(said({ type: 'buyWishes', ids: ['w1', 'w2'] }, 0, false)).toBe(
			'Added 2 things from the wishlist.'
		);
	});

	it('finds the name of a nested item that is gone', () => {
		expect(say({ type: 'removeItem', kind: 'gear', id: 'g2' })).toBe('Removed Refill.');
		expect(say({ type: 'updateItem', kind: 'gear', id: 'g1', equipped: false })).toBe(
			'Put away Medkit.'
		);
		expect(say({ type: 'removeContact', id: 'none' })).toBe('Removed the contact.');
	});

	it('says whether points went up or down', () => {
		const at = (base: number) =>
			({ doc: { ...doc, skills: [{ name: 'Pistols', base, karma: 0 }] } }) as never;
		const cmd = { type: 'setSkill', name: 'Pistols', base: 1 } as const;
		expect(describeChange([cmd], at(3), at(4))).toBe('Raised Pistols.');
		expect(describeChange([cmd], at(3), at(2))).toBe('Lowered Pistols.');
	});

	const at = (parts: object): Moment => ({ doc: { ...doc, ...parts } });
	const play: [AnyCommand, string][] = [
		[{ type: 'improveSkillGroup', name: 'Stealth' }, 'Raised the Stealth group'],
		[{ type: 'removeQuality', id: 'q1' }, 'Removed Addiction'],
		[{ type: 'bondFocus', gearId: 'g1' }, 'Bonded Medkit'],
		[{ type: 'payLifestyle', id: 'l1' }, 'Paid for Low'],
		[{ type: 'payLifestyle', id: 'l1', count: 3 }, 'Paid for Low 3 times'],
		[{ type: 'fireWeapon', id: 'w1', rounds: 1 }, 'Fired 1 round from Colt'],
		[{ type: 'fireWeapon', id: 'w1', rounds: 3 }, 'Fired 3 rounds from Colt'],
		[{ type: 'setDrugActive', id: 'd1', active: true }, 'Jazz is active'],
		[{ type: 'setDrugActive', id: 'd1', active: false }, 'Jazz wore off'],
		[{ type: 'setActiveCommlink', id: 'g1', active: true }, 'Medkit is now the active device'],
		[{ type: 'setHomeNode', id: 'g1', home: false }, 'Medkit is no longer the home node'],
		[{ type: 'dropSustained', id: 's1' }, 'Stopped sustaining Armor'],
		[{ type: 'dropSustained', id: 'gone' }, 'Stopped sustaining it']
	];
	it.each(play)('names what was used in play: %o', (cmd, text) => {
		const now = at({
			qualities: [{ id: 'q1', name: 'Addiction' }],
			lifestyles: [{ id: 'l1', name: 'Low' }],
			weapons: [{ id: 'w1', name: 'Colt' }],
			drugs: [{ id: 'd1', name: 'Jazz' }],
			spells: [{ id: 'p1', name: 'Armor' }],
			sustained: [{ id: 's1', objectId: 'p1' }]
		});
		expect(describeChange([cmd], now, now)).toBe(`${text}.`);
	});

	const more: [Record<string, unknown> & { type: AnyCommand['type'] }, string][] = [
		[{ type: 'improveKnowledgeSkill', id: 'g1' }, 'Raised Medkit'],
		[{ type: 'learnSpecialization', name: 'Revolvers' }, 'Learned the Revolvers specialization'],
		[{ type: 'learnSpell', name: 'Fireball' }, 'Learned Fireball'],
		[{ type: 'learnAIProgram', name: 'Browse' }, 'Installed Browse'],
		[{ type: 'buyPowerPoint' }, 'Bought a power point'],
		[{ type: 'bondStackedFocus' }, 'Bonded the stacked focus'],
		[{ type: 'editExpense' }, 'Changed the log entry'],
		[{ type: 'undoExpense' }, 'Took back the log entry'],
		[{ type: 'setIdentity', field: 'playerName' }, 'Changed the player name'],
		[{ type: 'setMetatype', name: 'Elf' }, 'Changed the metatype to Elf'],
		[{ type: 'setMetatype', name: 'Elf', metavariant: 'Dryad' }, 'Changed the metatype to Dryad'],
		[
			{ type: 'setPriority', category: 'special', value: 'B' },
			'Set the Magic or Resonance priority to B'
		],
		[{ type: 'setPriority', category: 'skills', value: 'A' }, 'Set the skills priority to A'],
		[{ type: 'setTalent', talent: 'Adept' }, 'Chose Adept'],
		[{ type: 'addSpecialization', name: 'Knives' }, 'Added the Knives specialization'],
		[{ type: 'removeSpecialization', name: 'Knives' }, 'Removed the Knives specialization'],
		[{ type: 'addKnowledgeSkill', name: 'Bars' }, 'Added Bars'],
		[{ type: 'addInitiationGrade' }, 'Added a grade'],
		[{ type: 'removeInitiationGrade' }, 'Removed the last grade'],
		[{ type: 'setTradition', name: 'Hermetic' }, 'Changed the tradition to Hermetic'],
		[
			{ type: 'setTraditionSpirit', category: 'health', name: 'Plant Spirit' },
			"Changed the tradition's health spirit"
		],
		[{ type: 'setPowerPoints' }, 'Raised power points'],
		[{ type: 'addLifeModule' }, 'Added the life module'],
		[{ type: 'clearHouseRules' }, 'Changed the house rules'],
		[{ type: 'setGameplayOption' }, 'Changed the gameplay option'],
		[{ type: 'updateContact', id: 'none' }, 'Changed the contact'],
		[{ type: 'addSpirit', name: 'Spirit of Fire' }, 'Added Spirit of Fire'],
		[{ type: 'updateSpirit', id: 'g1' }, 'Changed Medkit'],
		[{ type: 'removeSpirit', id: 'g1' }, 'Removed Medkit'],
		[{ type: 'unbondFocus', gearId: 'g1' }, 'Unbonded Medkit'],
		[{ type: 'createStackedFocus' }, 'Stacked the foci'],
		[{ type: 'unbondStackedFocus' }, 'Unbonded the stacked focus'],
		[{ type: 'reloadWeapon', id: 'g1' }, 'Reloaded Medkit'],
		[{ type: 'unloadWeapon', id: 'g1' }, 'Unloaded Medkit'],
		[{ type: 'setActiveClip', id: 'g1' }, 'Switched the clip of Medkit'],
		[{ type: 'useDose', id: 'g1' }, 'Took a dose of Medkit'],
		[{ type: 'setOverclocked', id: 'g1' }, 'Changed Medkit'],
		[{ type: 'setVehicleDamage', id: 'g1' }, 'Changed the damage on Medkit'],
		[{ type: 'addLocation', name: 'Van' }, 'Added the location Van'],
		[{ type: 'removeLocation', name: 'Van' }, 'Removed the location Van'],
		[{ type: 'setReputation' }, 'Changed the reputation'],
		[{ type: 'sustain', objectId: 'g1' }, 'Sustaining Medkit'],
		[{ type: 'updateSustained' }, 'Changed the sustained spell'],
		[{ type: 'addLimitModifier', name: ' ' }, 'Added the limit modifier'],
		[{ type: 'removeLimitModifier', id: 'none' }, 'Removed the limit modifier'],
		[{ type: 'addCustomImprovement' }, 'Added the improvement'],
		[{ type: 'updateCustomImprovement' }, 'Changed the improvement'],
		[{ type: 'removeCustomImprovement' }, 'Removed the improvement'],
		[{ type: 'addCalendarWeek' }, 'Added a week'],
		[{ type: 'updateCalendarWeek' }, 'Changed the notes of the week'],
		[{ type: 'removeCalendarWeek' }, 'Removed the week'],
		[{ type: 'changeCalendarStart' }, 'Moved the calendar']
	];
	it.each(more)('names every other change: %o', (cmd, text) => {
		expect(say(cmd as unknown as AnyCommand)).toBe(`${text}.`);
	});

	const item = { type: 'updateItem', kind: 'gear', id: 'g1' } as const;
	const edits: [AnyCommand, string][] = [
		[{ ...item, rating: 4 }, 'Set Medkit to rating 4'],
		[{ ...item, qty: 2 }, 'Set the quantity of Medkit to 2'],
		[{ ...item, equipped: true }, 'Equipped Medkit'],
		[{ ...item, wirelessOn: false }, 'Turned wireless off for Medkit'],
		[{ ...item, location: 'Van' }, 'Moved Medkit to Van'],
		[{ ...item, location: '' }, 'Took Medkit out of its location'],
		[{ ...item, notes: 'x' }, 'Changed the notes on Medkit'],
		[item, 'Changed Medkit'],
		[{ type: 'setIdentity', field: 'background', value: 'x' }, 'Changed the background'],
		[{ type: 'setIdentity', field: 'alias', value: 'x' }, 'Changed the alias'],
		[{ type: 'addContact', name: ' ' }, 'Added a contact'],
		[{ type: 'setNuyenKarma', karma: 1200 }, 'Set 1,200 karma aside for nuyen'],
		[{ type: 'addExpense', kind: 'Karma', amount: 5, reason: '' }, 'Added 5 karma'],
		[{ type: 'addExpense', kind: 'Nuyen', amount: -1500, reason: '' }, 'Spent 1,500¥']
	];
	it.each(edits)('names an edit: %o', (cmd, text) => {
		expect(say(cmd)).toBe(`${text}.`);
	});

	it('compares points for attributes, groups and knowledge skills', () => {
		const points = (base: number, karma: number) => ({ id: 'k1', name: 'Bars', base, karma });
		const low = at({
			attributes: { AGI: points(1, 0) },
			skillGroups: [points(2, 0)],
			knowledgeSkills: [points(3, 0)]
		});
		const high = at({
			attributes: { AGI: points(1, 1) },
			skillGroups: [points(2, 1)],
			knowledgeSkills: [points(3, 1)]
		});
		const cmds: [AnyCommand, string][] = [
			[{ type: 'setAttribute', abbrev: 'AGI' }, 'Agility'],
			[{ type: 'setSkillGroup', name: 'Bars' }, 'the Bars group'],
			[{ type: 'setKnowledgeSkill', id: 'k1' }, 'Bars']
		];
		for (const [cmd, what] of cmds) {
			expect(describeChange([cmd], low, high)).toBe(`Raised ${what}.`);
			expect(describeChange([cmd], high, low)).toBe(`Lowered ${what}.`);
		}
		// Something the character did not have before counts as raised.
		expect(describeChange([cmds[1][0]], at({ skillGroups: [] }), low)).toBe(
			'Raised the Bars group.'
		);
	});

	it('names both prices, and submersion for technomancers', () => {
		expect(say({ type: 'takeQuality', name: 'Lucky' }, { karma: 12, nuyen: 50 })).toBe(
			'Took Lucky for 12 karma and 50¥.'
		);
		const cmd: AnyCommand = { type: 'initiate' };
		const after = at({ resEnabled: true, magEnabled: false });
		expect(describeChange([cmd], at({}), after)).toBe('Submerged.');
		expect(describeChange([cmd], at({}), at({ magEnabled: true }))).toBe('Initiated.');
	});

	it('names several commands by the last one', () => {
		const add: AnyCommand = { type: 'addLocation', list: 'gear', name: 'Van' };
		expect(describeChange([add, { ...item, location: 'Van' }], at({}), at({}))).toBe(
			'Moved Medkit to Van.'
		);
		expect(describeChange([], at({}), at({}))).toBe('Saved.');
	});
});
