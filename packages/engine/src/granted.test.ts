// SPDX-License-Identifier: GPL-3.0-or-later
// Bonuses Chummer's data has and the app used to drop: choices, things that come with an item, pairs
// of ware, free spells and what a sustained spell does.
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { checkBuild } from './build.ts';
import { applyCareerCommand } from './career.ts';
import { newCharacter, type Character, type CharacterInput } from './character.ts';
import { collectImprovements } from './collect.ts';
import { applyCommand, type Command } from './commands.ts';
import { freeSpells, pickFreeSpells } from './free-spells.ts';
import { grantItems, removeGranted } from './grants.ts';
import { improvement } from './improvement.ts';
import { itemPrompt } from './prompts.ts';
import { buildSheet } from './sheet.ts';
import { spiritOptions } from './spirits.ts';
import { changesSheet, sustainedImprovements } from './sustained-spells.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

const attrs = (v: Record<string, number>) =>
	Object.fromEntries(Object.entries(v).map(([k, total]) => [k, { base: total - 1, karma: 0 }]));

describe.skipIf(!haveCharacters)('granted bonuses, with the Chummer data', () => {
	const rules = new RulesIndex(dataBundle());
	const docOf = (doc: Partial<CharacterInput> = {}) =>
		newCharacter({
			buildMethod: 'Priority',
			metatype: { name: 'Human', category: 'Metahuman' },
			...doc
		});
	const mage = { magEnabled: true, magician: true, attributes: attrs({ MAG: 4, LOG: 4 }) };
	let next = 0;
	const ctx = { rules, newId: () => `new-${++next}` };
	const run = (doc: Character, ...cmds: Command[]) =>
		cmds.reduce((d, c) => applyCommand(d, c, ctx), doc);
	const quality = (name: string, extra?: string): Command => ({
		type: 'addItem',
		kind: 'quality',
		name,
		extra
	});
	const sheetOf = (d: Character) => {
		const { improvements, warnings } = collectImprovements(d, rules);
		return { ...buildSheet(d, { rules, improvements }), warnings, improvements };
	};
	const checkOf = (d: Character) => {
		const { improvements } = collectImprovements(d, rules);
		return checkBuild(d, { rules, improvements, sheet: buildSheet(d, { rules, improvements }) });
	};
	const promptOf = (name: string, d = docOf()) =>
		itemPrompt(rules.find('quality', '', name)!.node, d, rules);
	const attribute = (d: Character, name: string) =>
		sheetOf(d).attributes.find((a) => a.abbrev === name)!.totalValue;

	it('leaves no bonus of a quality, piece of ware, power or mentor unknown', () => {
		const unknown = new Set<string>();
		const record = (kind: 'quality' | 'cyberware' | 'bioware' | 'critterPower' | 'power') => {
			const file = { quality: 'qualities', critterPower: 'critterpowers', power: 'powers' }[
				kind as 'quality'
			];
			const list =
				kind === 'quality'
					? 'qualities'
					: kind === 'cyberware'
						? 'cyberwares'
						: kind === 'bioware'
							? 'biowares'
							: 'powers';
			return rules.bundle.files[`${file ?? kind}.xml`]?.[list] ?? [];
		};
		for (const kind of ['quality', 'cyberware', 'bioware', 'critterPower', 'power'] as const) {
			const key = {
				quality: 'qualities',
				cyberware: 'cyberware',
				bioware: 'cyberware',
				critterPower: 'critterPowers',
				power: 'powers'
			}[kind];
			for (const r of record(kind)) {
				const item = {
					id: 'x',
					sourceId: r.id,
					name: r.name,
					rating: 1,
					type: 'Positive',
					kind: kind === 'bioware' ? 'Bioware' : 'Cyberware'
				};
				const d = docOf({ [key]: [item] } as never);
				for (const w of collectImprovements(d, rules).warnings)
					if (w.startsWith('Unknown bonus')) unknown.add(w);
			}
		}
		expect([...unknown]).toEqual([]);
	});

	it('takes 10% off the kind of vehicle a dealer connection is for', () => {
		const car = { type: 'addItem', kind: 'vehicle', name: 'Ford Americar (Sedan)' } as const;
		expect(promptOf('Dealer Connection')).toMatchObject({
			options: ['Drones', 'Groundcraft', 'Watercraft', 'Aircraft']
		});
		const spent = (d: Character) => checkOf(d).pools.nuyen.used;
		const plain = spent(run(docOf(), car));
		expect(spent(run(docOf(), quality('Dealer Connection', 'Groundcraft'), car))).toBe(plain * 0.9);
		expect(spent(run(docOf(), quality('Dealer Connection', 'Drones'), car))).toBe(plain);
		expect(
			promptOf('Dealer Connection', run(docOf(), quality('Dealer Connection', 'Drones')))
		).toMatchObject({ options: ['Groundcraft', 'Watercraft', 'Aircraft'] });
	});

	it('uses another attribute for a skill, or for one specialization of it', () => {
		const skills = [
			{ sourceId: '', name: 'Etiquette', base: 3 },
			{
				sourceId: '',
				name: 'Negotiation',
				base: 3,
				specializations: [{ id: 's', name: 'Diplomacy' }]
			}
		];
		const base = { attributes: attrs({ CHA: 2, INT: 5, LOG: 6 }), skills };
		const s = sheetOf(
			run(
				docOf(base as Partial<CharacterInput>),
				quality('Empathic Listener'),
				quality('Master Debater')
			)
		);
		expect(s.skills.find((x) => x.name === 'Etiquette')).toMatchObject({
			attribute: 'INT',
			pool: 8
		});
		const n = s.skills.find((x) => x.name === 'Negotiation')!;
		expect(n.pool).toBe(5);
		expect(n.specializations[0]!.pool).toBe(3 + 6 + 2);
	});

	it('gives an expertise with Inspired', () => {
		const p = promptOf('Inspired') as { options: string[] };
		const d = run(
			docOf({
				attributes: attrs({ INT: 3 }),
				skills: [{ sourceId: '', name: 'Artisan', base: 2 }] as never
			}),
			quality('Inspired', p.options[0])
		);
		expect(sheetOf(d).skills.find((s) => s.name === 'Artisan')!.specializations).toEqual([
			{ name: p.options[0], expertise: true, free: true, pool: 2 + 3 + 3 }
		]);
	});

	it('adds what an item brings along, and takes it away with it', () => {
		const pony = run(docOf(), quality('One Trick Pony'));
		expect(pony.martialArts).toMatchObject([{ name: 'One Trick Pony', free: true }]);
		// The improvement that links them in a .chum5; the export fills in the id.
		expect(collectImprovements(pony, rules).improvements).toEqual(
			expect.arrayContaining([expect.objectContaining({ type: 'MartialArt', improvedName: '' })])
		);
		expect(
			run(pony, { type: 'removeItem', kind: 'quality', id: pony.qualities[0]!.id }).martialArts
		).toEqual([]);

		const busted = run(docOf(), quality('Busted Cyberware', 'Left ear'));
		// It costs nothing by its record, so no price is kept.
		expect(busted.cyberware).toMatchObject([{ name: 'Busted Ware' }]);
		expect(busted.cyberware[0]).not.toHaveProperty('cost');
		expect(sheetOf(busted).essence).toBe(5.5);

		const innate = run(docOf(), {
			type: 'addItem',
			kind: 'critterPower',
			name: 'Innate Spell',
			extra: 'Fireball'
		});
		expect(innate.spells).toMatchObject([{ name: 'Fireball', grade: -1 }]);
		expect(checkOf(innate).karmaSpent.find((k) => k.label === 'Spells')).toBeUndefined();

		const whole = run(docOf(), { type: 'addItem', kind: 'cyberware', name: 'Datajack' });
		const healed = run(whole, { type: 'addItem', kind: 'bioware', name: 'Revitalization' });
		expect(sheetOf(healed).essence).toBeCloseTo(sheetOf(whole).essence + 0.1);
	});

	it('bars bioware from a sensitive system, and stops at the natural maximum when infirm', () => {
		const d = run(docOf(), quality('Sensitive System'));
		expect(
			collectImprovements(d, rules).improvements.some((i) => i.type === 'DisableBioware')
		).toBe(true);
		expect(() => run(d, { type: 'addItem', kind: 'bioware', name: "Cat's Eyes" })).toThrow(
			'bioware'
		);
		const infirm = run(docOf(), quality('Infirm'));
		expect(
			collectImprovements(infirm, rules).improvements.filter((i) => i.type === 'AttributeMaxClamp')
		).toHaveLength(4);
	});

	it('raises what a drug raises with Narco', () => {
		const drugs = [{ id: 'd', name: 'Jazz', active: true }];
		const rea = (cyberware: unknown[]) =>
			attribute(docOf({ drugs, cyberware, attributes: attrs({ REA: 3 }) } as never), 'REA');
		expect(rea([{ id: 'n', name: 'Narco', kind: 'Bioware' }])).toBe(rea([]) + 1);
	});

	describe('pairs of ware', () => {
		const ware = (id: string, name: string, more: object = {}) => ({
			id,
			name,
			rating: 1,
			...more
		});
		const doc = (...cyberware: object[]) =>
			docOf({ cyberware, attributes: attrs({ REA: 3 }) } as never);
		const wired = ware('w', 'Wired Reflexes', { wirelessOn: true });
		const enhancers = ware('e', 'Reaction Enhancers', { wirelessOn: true, rating: 2 });

		it('lets Wired Reflexes and Reaction Enhancers add up with their wireless on', () => {
			expect(attribute(doc(wired, enhancers), 'REA')).toBe(3 + 1 + 2);
			expect(attribute(doc(wired, { ...enhancers, wirelessOn: false }), 'REA')).toBe(3 + 2);
		});

		it('counts a pair once', () => {
			const swim = (...c: object[]) =>
				sheetOf(doc(...c)).improvements.filter(
					(i) => i.sourceName.endsWith('Pair') && i.type === 'Skill'
				);
			const fin = (id: string) => ware(id, 'Cyberfins (Hands)');
			expect(swim(fin('a'))).toHaveLength(0);
			expect(swim(fin('a'), fin('b'))).toMatchObject([
				{ sourceName: 'aPair', improvedName: 'Swimming', value: 1 }
			]);
			expect(swim(fin('a'), fin('b'), fin('c'))).toHaveLength(1);
		});

		it('gives no bonus to two of the ware that needs another beside it', () => {
			const online = (...c: object[]) =>
				sheetOf(doc(...c)).improvements.filter((i) => i.sourceName.endsWith('WirelessPair')).length;
			expect(online(wired, enhancers)).toBeGreaterThan(0);
			expect(online(enhancers, { ...enhancers, id: 'e2' })).toBe(0);
			// The wireless of what holds it has to be on as well.
			const inArm = (wirelessOn: boolean) =>
				ware('arm', 'Obvious Lower Arm', { wirelessOn, children: [enhancers] });
			expect(online(wired, inArm(true))).toBeGreaterThan(0);
			expect(online(wired, inArm(false))).toBe(0);
		});

		it('pairs ware on the same side when it goes with something else, but not another choice', () => {
			const pairs = (...c: object[]) =>
				sheetOf(doc(...c)).improvements.filter((i) => i.sourceName.endsWith('Pair')).length;
			const callus = (id: string, part: string, more: object = {}) =>
				ware(id, `Striking Callus (${part})`, { kind: 'Bioware', location: 'Left', ...more });
			expect(pairs(callus('a', 'Hands'), callus('b', 'Feet'))).toBe(1);
			expect(pairs(callus('a', 'Hands'), callus('b', 'Feet', { extra: 'Other' }))).toBe(0);
			expect(pairs(callus('a', 'Hands'), ware('b', 'Cyberfins (Hands)'))).toBe(0);
		});

		it('pairs a left with a right only', () => {
			const callus = (id: string, location: string) =>
				ware(id, 'Claws, Fixed (Hands)', { kind: 'Bioware', location });
			const pairs = (...c: object[]) =>
				sheetOf(doc(...c)).improvements.filter((i) => i.sourceName.endsWith('Pair'));
			expect(pairs(callus('a', 'Left'), callus('b', 'Left'))).toHaveLength(0);
			expect(pairs(callus('a', 'Left'), callus('b', 'Right'))).toHaveLength(1);
		});
	});

	describe('free spells', () => {
		const spellslinger = docOf({
			...mage,
			skills: [{ sourceId: '', name: 'Spellcasting', base: 2 }] as never,
			qualities: [{ id: 'q', name: 'Dedicated Spellslinger', type: 'Positive' }] as never
		});
		const learn = (name: string): Command => ({ type: 'addItem', kind: 'spell', name });

		it('are one a rank for a Dedicated Spellslinger', () => {
			const d = run(spellslinger, learn('Fireball'), learn('Manabolt'), learn('Stunbolt'));
			const b = checkOf(d);
			expect(b.freeSpells).toHaveLength(2);
			expect(b.karmaSpent.find((k) => k.label === 'Spells')!.karma).toBeLessThanOrEqual(5);
		});

		it('are touch spells for half of Magic for a Barehanded Adept', () => {
			const list = [
				{ type: 'FreeSpellsATT', improvedName: 'MAG', uniqueName: 'half,touchonly', enabled: true }
			];
			const d = docOf(mage);
			expect(freeSpells(d, list as never, sheetOf(d))).toEqual({ touch: 2, any: 0 });
		});

		it('are one more for a specialization in a category of spells that is paid for', () => {
			const withSpec = (specs: string[], ...names: string[]) => {
				const d = run(
					{
						...spellslinger,
						skills: [
							{
								...spellslinger.skills[0]!,
								specializations: specs.map((name, i) => ({ id: `s${i}`, name }))
							}
						]
					} as unknown as Character,
					...names.map(learn)
				);
				return checkOf(d).freeSpells.map((id) => d.spells.find((s) => s.id === id)!.name);
			};
			const spells = ['Fireball', 'Manabolt', 'Heal', 'Armor'];
			expect(withSpec([], ...spells)).toEqual(['Fireball', 'Manabolt']);
			expect(withSpec(['Combat'], ...spells)).toEqual(['Fireball', 'Manabolt', 'Heal']);
			expect(withSpec(['Illusion'], ...spells)).toEqual(['Fireball', 'Manabolt']);
			expect(withSpec(['Combat', 'Health'], ...spells)).toEqual(spells);
		});

		it('of a Barehanded Adept go to the touch spells', () => {
			const d = run(
				docOf({
					...mage,
					qualities: [{ id: 'q', name: 'Barehanded Adept', type: 'Positive' }]
				} as never),
				...['Fireball', 'Heal', 'Death Touch', 'Armor'].map(learn)
			);
			const free = checkOf(d).freeSpells.map((id) => d.spells.find((s) => s.id === id)!.name);
			expect(free).toEqual(['Heal', 'Death Touch']);
		});

		it('round up half of an odd Magic, and add up what is given outright', () => {
			const d = docOf({ ...mage, attributes: attrs({ MAG: 5 }) });
			const imp = (type: string, more: object = {}) => ({
				type,
				improvedName: '',
				enabled: true,
				value: 0,
				...more
			});
			const count = (...list: object[]) => freeSpells(d, list as never, sheetOf(d));
			const half = { improvedName: 'MAG', uniqueName: 'half' };
			expect(count(imp('FreeSpellsATT', half))).toEqual({ touch: 0, any: 3 });
			expect(count(imp('FreeSpellsATT', { improvedName: 'MAG' }))).toEqual({ touch: 0, any: 5 });
			expect(count(imp('FreeSpells', { value: 2 }), imp('FreeSpells', { value: 1 }))).toEqual({
				touch: 0,
				any: 3
			});
			expect(count(imp('FreeSpells', { value: 2, enabled: false }), imp('Armor'))).toEqual({
				touch: 0,
				any: 0
			});
			expect(count(imp('FreeSpellsSkill', { improvedName: 'Spellcasting' })).any).toBe(0);
		});

		it('are used up by those already marked free', () => {
			const spells = ['Heal', 'Fireball', 'Death Touch', 'Armor'].map((name, i) => ({
				id: `s${i}`,
				name,
				freeBonus: i === 0
			}));
			const d = docOf({ ...mage, spells } as never);
			const picked = (touch: number, any: number) => [
				...pickFreeSpells(d, d.spells.slice(1), { touch, any }, rules)
			];
			expect(picked(1, 0)).toEqual([]);
			expect(picked(2, 0)).toEqual(['s2']);
			expect(picked(1, 1)).toEqual(['s1']);
			expect(picked(0, 2)).toEqual(['s1']);
			// A touch spell takes any free one when those for touch are used up.
			expect(picked(1, 2)).toEqual(['s1', 's2']);
		});

		it('cost nothing in play while some are left', () => {
			let d: Character = { ...spellslinger, created: true };
			d = {
				...d,
				expenses: [
					{ id: 'k', date: '2080-01-01', amount: 50, reason: 'Run', type: 'Karma' }
				] as never
			};
			const career = { ...ctx, now: () => '2080-01-02' };
			for (const name of ['Fireball', 'Manabolt', 'Stunbolt'])
				d = applyCareerCommand(d, { type: 'learnSpell', name } as never, career as never);
			expect(d.spells.map((s) => s.freeBonus)).toEqual([true, true, false]);
		});
	});

	it('asks for the attribute when a spell is learned in play', () => {
		const d = {
			...docOf(mage),
			created: true,
			expenses: [{ id: 'k', date: '2080-01-01', amount: 50, reason: 'Run', type: 'Karma' }] as never
		};
		const learn = { type: 'learnSpell', name: 'Increase [Attribute]' } as const;
		expect(() => applyCareerCommand(d, learn, ctx)).toThrow('Choose an attribute');
		expect(applyCareerCommand(d, { ...learn, extra: 'AGI' }, ctx).spells).toMatchObject([
			{ extra: 'AGI' }
		]);
	});

	it('applies the net hits of a spell sustained on oneself', () => {
		const spells = [
			{ id: 'a', name: 'Armor' },
			{ id: 'c', name: 'Combat Sense' },
			{ id: 'i', name: 'Increase [Attribute]', extra: 'AGI' }
		];
		const on = (netHits: number) =>
			sheetOf(
				docOf({
					...mage,
					spells,
					sustained: spells.map((s) => ({
						id: `s${s.id}`,
						kind: 'Spell',
						objectId: s.id,
						force: 4,
						netHits,
						self: false
					}))
				} as never)
			);
		const [none, three] = [on(0), on(3)];
		expect(three.derived.armor).toBe(none.derived.armor + 3);
		expect(three.defenses.attack.total).toBe(none.defenses.attack.total + 3);
		expect(three.attributes.find((a) => a.abbrev === 'AGI')!.totalValue).toBe(4);
	});

	it('gives nothing for a spell on someone else, without a choice, or for a sprite', () => {
		const spells = [
			{ id: 'a', name: 'Armor' },
			{ id: 'i', name: 'Increase [Attribute]' },
			{ id: 'r', name: 'Increase Reflexes' },
			{ id: 'h', name: 'Heal' }
		];
		const given = (objectId: string, netHits: number, kind = 'Spell') =>
			sustainedImprovements(
				docOf({
					...mage,
					spells,
					sustained: [{ id: 's', kind, objectId, force: 4, netHits }]
				} as never)
			).map((i) => [i.type, i.value]);
		expect(given('a', 1)).toEqual([['Armor', 1]]);
		for (const none of [
			given('a', 0),
			given('i', 3),
			given('h', 3),
			given('gone', 3),
			given('a', 3, 'ComplexForm')
		])
			expect(none).toEqual([]);
		expect(given('r', 3)).toEqual([
			['Initiative', 3],
			['InitiativeDice', 1]
		]);
		expect(spells.map(changesSheet)).toEqual([true, true, true, false]);
	});

	describe('limits at creation', () => {
		it('are twice Magic for each of spells, rituals and preparations', () => {
			const spells = (n: number, more: object = {}) =>
				Array.from({ length: n }, (_, i) => ({
					id: `s${JSON.stringify(more)}${i}`,
					name: 'Fireball',
					...more
				}));
			const over = (list: object[]) =>
				checkOf(docOf({ ...mage, spells: list } as never)).problems.filter((p) =>
					p.includes('Magic × 2')
				);
			const mag = sheetOf(docOf(mage)).specialAttributes.find(
				(a) => a.abbrev === 'MAG'
			)!.totalValue;
			expect(over([...spells(mag * 2), ...spells(mag * 2, { alchemical: true })])).toEqual([]);
			expect(over(spells(mag * 2 + 1))).toEqual([
				`${mag * 2 + 1} spells, more than ${mag * 2} at creation (Magic × 2).`
			]);
		});

		it('count rituals apart from spells, for the awakened only', () => {
			const list = (name: string, n: number, more: object = {}) =>
				Array.from({ length: n }, (_, i) => ({ id: `${name}${i}`, name, ...more }));
			const over = (doc: object) =>
				checkOf(docOf({ ...mage, attributes: attrs({ MAG: 2 }), ...doc } as never)).problems.filter(
					(p) => p.includes('Magic × 2')
				);
			const spells = list('Fireball', 4);
			expect(over({ spells: [...spells, ...list('Ward', 4)] })).toEqual([]);
			expect(over({ spells: [...spells, ...list('Ward', 5)] })).toEqual([
				'5 rituals, more than 4 at creation (Magic × 2).'
			]);
			expect(over({ spells: list('Fireball', 5, { alchemical: true }) })).toEqual([
				'5 alchemical preparations, more than 4 at creation (Magic × 2).'
			]);
			expect(over({ spells: list('Fireball', 5), magEnabled: false })).toEqual([]);
			const foci = (rating: number) => ({
				gear: ['p', 'q'].map((id) => ({
					id,
					name: 'Masking Focus',
					category: 'Foci',
					rating,
					bonded: true,
					equipped: true
				})),
				foci: [{ gearId: 'p' }, { gearId: 'q' }]
			});
			expect(over(foci(2))).toEqual([]);
			expect(over(foci(3))).toEqual([
				'Bonded foci of Force 6, more than 4 at creation (Magic × 2).'
			]);
		});

		it('are Logic for complex forms, unless a house rule lifts it', () => {
			const forms = Array.from({ length: 4 }, (_, i) => ({ id: `f${i}`, name: 'Cleaner' }));
			const d = docOf({
				technomancer: true,
				resEnabled: true,
				attributes: attrs({ LOG: 3 }),
				complexForms: forms
			} as never);
			const over = (x: Character) => checkOf(x).problems.filter((p) => p.includes('(Logic)'));
			expect(over(d)).toEqual(['4 complex forms, more than 3 at creation (Logic).']);
			expect(over({ ...d, complexForms: d.complexForms.slice(1) })).toEqual([]);
			expect(over({ ...d, houseRules: { ignoreComplexFormLimit: true } })).toEqual([]);
		});

		it('are twice Magic for the Force of bonded foci, and 6 for device ratings', () => {
			const gear = [
				{ id: 'p', name: 'Power Focus', category: 'Foci', rating: 9, bonded: true, equipped: true },
				{ id: 'd', name: 'Security Deck: Great Wall', category: 'Cyberdecks', equipped: true }
			];
			const problems = checkOf(docOf({ ...mage, gear, foci: [{ gearId: 'p' }] } as never)).problems;
			expect(problems).toContainEqual(expect.stringContaining('Bonded foci of Force 9'));
			expect(problems).toContainEqual(
				expect.stringContaining('Device rating above 6 at creation: Security Deck')
			);
		});
	});

	describe('things and choices a bonus brings', () => {
		const node = (kind: 'quality' | 'echo' | 'critterPower' | 'bioware', name: string) =>
			rules.find(kind, '', name)!.node;
		const granted = (n: ReturnType<typeof node>, choice?: string) => {
			const d = docOf();
			grantItems(d, n, 'q1', choice, ctx);
			return d;
		};

		it('adds a prepared spell, a program and an echo, free of charge', () => {
			const [spell] = granted(node('quality', 'Alchemical Armorer')).spells;
			expect(spell).toMatchObject({
				name: 'Alter Ballistics',
				category: 'Manipulation',
				alchemical: true,
				limited: false,
				extended: false,
				freeBonus: false,
				grade: -1,
				addedBy: 'q1'
			});
			expect(spell!.page).toBe(rules.find('spell', '', 'Alter Ballistics')!.page);
			const ai = granted(node('quality', 'Inherent Program'), 'Armor');
			expect(ai.aiPrograms).toMatchObject([{ name: 'Armor', free: true, addedBy: 'q1' }]);
			expect(ai.spells).toEqual([]);
			expect(granted(node('quality', 'Resonant Stream: Sourceror')).metamagics).toMatchObject([
				{ kind: 'Echo', grade: -1, paidWithKarma: false, addedBy: 'q1' }
			]);
		});

		it('adds nothing for an answer that names nothing, or without a bonus', () => {
			for (const d of [
				granted(node('quality', 'Inherent Program'), 'No such program'),
				granted(node('quality', 'Inherent Program')),
				granted(node('critterPower', 'Innate Spell'), 'No such spell'),
				granted({ n: 'quality', c: [{ n: 'name', t: 'Plain' }] })
			])
				expect([d.aiPrograms, d.spells]).toEqual([[], []]);
		});

		it('adds ware of its own kind, rating and grade, that costs no Essence of its own', () => {
			expect(granted(node('bioware', 'Revitalization')).cyberware).toMatchObject([
				{
					kind: 'Cyberware',
					rating: 10,
					includedInParent: false,
					essenceDiscount: 0,
					prototypeTranshuman: false,
					wirelessOn: false,
					addedBy: 'q1'
				}
			]);
			const made = (type: string, name: string, rating?: string) =>
				granted({
					n: 'quality',
					c: [
						{
							n: 'bonus',
							c: [
								{
									n: 'addware',
									c: [
										{ n: 'name', t: name },
										{ n: 'type', t: type },
										...(rating ? [{ n: 'rating', t: rating }] : [])
									]
								}
							]
						}
					]
				}).cyberware;
			expect(made('bioware', 'Muscle Toner', '2')).toMatchObject([
				{ name: 'Muscle Toner', kind: 'Bioware', rating: 2, cost: '0' }
			]);
			expect(made('cyberware', 'Datajack')).toMatchObject([{ kind: 'Cyberware', rating: 1 }]);
			expect(made('cyberware', 'No such ware')).toEqual([]);
		});

		it('takes away only what the item brought', () => {
			const thing = (id: string, name: string, addedBy?: string) => ({ id, name, addedBy });
			const both = (name: string) => [
				thing('a', name, 'q1'),
				thing('b', name, 'q2'),
				thing('c', name)
			];
			const d = docOf({
				qualities: both('Toughness'),
				gear: both('Medkit'),
				spells: both('Heal'),
				aiPrograms: both('Armor'),
				metamagics: both('Centering'),
				martialArts: both('Karate'),
				cyberware: both('Datajack')
			} as never);
			removeGranted(d, 'q1');
			for (const list of [
				d.qualities,
				d.gear,
				d.spells,
				d.aiPrograms,
				d.metamagics,
				d.martialArts,
				d.cyberware
			])
				expect(list.map((x) => x.id)).toEqual(['b', 'c']);
		});

		it('records the choice, and says when there is none', () => {
			const collected = (item: object) => {
				const { improvements, warnings } = collectImprovements(docOf(item as never), rules);
				return { types: improvements.map((i) => [i.type, i.improvedName, i.value]), warnings };
			};
			const q = (name: string, extra?: string) => ({
				qualities: [{ id: 'q', name, type: 'Positive', extra }]
			});
			const ware = (name: string, extra?: string) => ({
				cyberware: [{ id: 'w', name, grade: 'Standard', extra }]
			});
			for (const [item, warning] of [
				[q('Dealer Connection'), 'dealerconnection needs a choice'],
				[q('Sprite Affinity'), 'selectsprite needs a choice'],
				[q('Inspired'), 'selectexpertise needs a choice'],
				[q('Inherent Program'), 'selectinherentaiprogram needs a choice'],
				[ware('Implant Medic'), 'selectcyberware needs a choice'],
				[{ critterPowers: [{ id: 'c', name: 'Innate Spell' }] }, 'selectspell needs a choice']
			] as const)
				expect(collected(item).warnings.join()).toContain(warning);
			const sprite = collected(q('Sprite Affinity', 'Companion Sprite'));
			expect(sprite.warnings).toEqual([]);
			expect(sprite.types).toContainEqual(['AddSprite', 'Companion Sprite', 0]);
			expect(collected(ware('Implant Medic', 'Datajack')).types).toContainEqual([
				'Text',
				'Datajack',
				0
			]);
			expect(
				collected({ critterPowers: [{ id: 'c', name: 'Innate Spell', extra: 'Heal' }] }).types
			).toContainEqual(['Spell', '', 0]);
		});

		it('raises the limit that an adept with the Chaos mentor picked', () => {
			const limits = (extra?: string) => {
				const s = sheetOf(
					docOf({
						adept: true,
						magEnabled: true,
						powers: [{ id: 'p', name: 'Improved Potential (Chaos Mentor)', rating: 1, extra }]
					} as never)
				);
				return [s.derived.limitPhysical, s.derived.limitMental, s.derived.limitSocial, s.warnings];
			};
			const [p, m, s] = limits() as number[];
			expect((limits()[3] as string[]).join()).toContain('selectlimit needs a choice');
			expect(limits('Physical')).toEqual([p! + 1, m, s, []]);
			expect(limits('Mental')).toEqual([p, m! + 1, s, []]);
			expect(limits('Social')).toEqual([p, m, s! + 1, []]);
		});

		it('offers the sprite of Sprite Affinity to a technomancer only', () => {
			const names = (doc: object, enabled = true) =>
				spiritOptions(docOf(doc as never), rules, [
					improvement({
						type: 'AddSprite',
						source: 'Quality',
						sourceName: 'q',
						improvedName: 'Paladin Sprite',
						enabled
					})
				]).names;
			const technomancer = { technomancer: true, resEnabled: true };
			expect(names(technomancer)).toContain('Paladin Sprite');
			expect(names(technomancer, false)).not.toContain('Paladin Sprite');
			expect(names({ ...mage, tradition: { name: 'Hermetic' } })).not.toContain('Paladin Sprite');
		});

		it('asks for each of these choices with a list that fits', () => {
			const options = (kind: Parameters<typeof node>[0], name: string) =>
				itemPrompt(node(kind, name), docOf(), rules) as { label: string; options: string[] };
			const group = options('quality', 'Incompetent');
			expect(group.label).toBe('Skill group');
			expect(group.options).toHaveLength(15);
			expect(group.options.slice(0, 2)).toEqual(['Acting', 'Athletics']);
			expect(options('quality', 'Sprite Affinity').options).toEqual(
				expect.arrayContaining(['Companion Sprite', 'Crack Sprite'])
			);
			expect(options('quality', 'Sprite Affinity').options.every((n) => n.endsWith('Sprite'))).toBe(
				true
			);
			expect(options('quality', 'Inherent Program')).toMatchObject({ label: 'Program' });
			const spells = options('critterPower', 'Innate Spell');
			expect(spells.label).toBe('Spell');
			expect(spells.options).toEqual(expect.arrayContaining(['Fireball', 'Heal']));
			expect(new Set(spells.options).size).toBe(spells.options.length);
			const ware = (name: string) =>
				(
					itemPrompt(rules.find('cyberware', '', name)!.node, docOf(), rules) as {
						options: string[];
					}
				).options;
			const nano = ware('Nanohive, Soft');
			expect(nano).toContain('Oxyrush');
			expect(nano).not.toContain('Datajack');
			expect(ware('Implant Medic')).toEqual(expect.arrayContaining(['Datajack', 'Oxyrush']));
		});

		it('suggests what the character has for a text', () => {
			const d = docOf({
				contacts: [
					{ id: 'c', name: 'Mr. Tanaka' },
					{ id: 'e', name: '' }
				],
				knowledgeSkills: [
					{ id: 'k', name: 'Seattle Gangs', type: 'Street' },
					{ id: 'l', name: 'Sperethiel', type: 'Language' }
				]
			} as never);
			const ask = (kind: 'quality' | 'gear', name: string) =>
				itemPrompt(rules.find(kind, '', name)!.node, d, rules);
			expect(ask('gear', 'Knowsoft')).toEqual({
				kind: 'text',
				label: 'Knowledge skill',
				suggestions: ['Seattle Gangs']
			});
			expect(ask('gear', 'Linguasoft')).toMatchObject({ suggestions: ['Sperethiel'] });
			expect(ask('quality', 'Sensei')).toEqual({
				kind: 'text',
				label: 'Contact and what they teach',
				suggestions: ['Mr. Tanaka']
			});
		});
	});
});
