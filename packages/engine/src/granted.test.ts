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
import { freeSpells } from './free-spells.ts';
import { itemPrompt } from './prompts.ts';
import { buildSheet } from './sheet.ts';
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
});
