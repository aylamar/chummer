// SPDX-License-Identifier: GPL-3.0-or-later
// Rules the sheet used to leave out, with the real records that bring them into play.
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { newCharacter, type CharacterInput } from './character.ts';
import { collectImprovements } from './collect.ts';
import { naturalWeapons } from './metatype.ts';
import { itemPrompt } from './prompts.ts';
import { buildSheet } from './sheet.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

/** Points above the minimum of 1 for a human. */
const attrs = (v: Record<string, number>) =>
	Object.fromEntries(Object.entries(v).map(([k, total]) => [k, { base: total - 1, karma: 0 }]));
const skill = (name: string, base: number) => ({ sourceId: '', name, base });

describe.skipIf(!haveCharacters)('missed rules, with the Chummer data', () => {
	const rules = new RulesIndex(dataBundle());
	const docOf = (doc: Partial<CharacterInput>) =>
		newCharacter({
			buildMethod: 'Priority',
			metatype: { name: 'Human', category: 'Metahuman' },
			...doc
		});
	const sheetOf = (doc: Partial<CharacterInput>) => {
		const d = docOf(doc);
		const { improvements, warnings } = collectImprovements(d, rules);
		return { ...buildSheet(d, { rules, improvements }), warnings };
	};
	const attribute = (s: ReturnType<typeof sheetOf>, name: string) =>
		s.attributes.find((a) => a.abbrev === name)!.totalValue;

	describe('metatypes', () => {
		it('gives a troll its armor, reach and lifestyle cost', () => {
			const s = sheetOf({
				metatype: { name: 'Troll', category: 'Metahuman' },
				weapons: [{ id: 'club', name: 'Club', equipped: true }],
				lifestyles: [{ id: 'l', name: 'Low', baseLifestyle: 'Low', months: 1 }]
			});
			expect(s.warnings).toEqual([]);
			expect(s.derived.armor).toBe(1);
			const club = Number(
				rules.find('weapon', '', 'Club')!.node.c!.find((c) => c.n === 'reach')!.t
			);
			expect(s.weapons.find((w) => w.name === 'Club')!.reach).toBe(club + 1);
			expect(s.weapons.find((w) => w.name === 'Unarmed Attack')).toMatchObject({
				reach: 1,
				natural: true
			});
			expect(s.lifestyles[0]!.cost).toBe(4000);
			expect(s.qualities).toContainEqual(
				expect.objectContaining({ name: 'Thermographic Vision', fromMetatype: true })
			);
		});

		it('uses the bonus of the metavariant, and leaves ranged weapons alone', () => {
			const fomorian = sheetOf({
				metatype: { name: 'Troll', category: 'Metahuman', metavariant: { name: 'Fomorian' } },
				weapons: [{ id: 'g', name: 'Ares Predator V', equipped: true }]
			});
			expect(fomorian.derived.armor).toBe(0);
			expect(fomorian.qualities.map((q) => q.name)).toContain('Arcane Arrester');
			expect(fomorian.weapons.find((w) => w.id === 'g')!.reach).toBe(0);
		});

		it('gives claws and bites, once', () => {
			const doc = docOf({ metatype: { name: 'Wolf', category: 'Shapeshifter' } });
			const own = naturalWeapons(doc, rules);
			expect(own.length).toBe(1);
			const listed = docOf({
				metatype: doc.metatype,
				weapons: own.map((w) => ({ id: w.id, name: w.name }))
			});
			expect(naturalWeapons(listed, rules)).toEqual([]);
			expect(collectImprovements(doc, rules).warnings).toEqual([]);
		});
	});

	describe('armor encumbrance', () => {
		const heavy = (STR: number, pieces = 3) => ({
			attributes: attrs({ STR, AGI: 5, REA: 4 }),
			armor: [
				{ id: 'j', name: 'Armor Jacket', equipped: true },
				{ id: 's', name: 'Ballistic Shield', equipped: true },
				{ id: 'h', name: 'Helmet', equipped: true }
			].slice(0, pieces)
		});
		it('takes off AGI and REA for every 2 points beyond Strength', () => {
			const s = sheetOf(heavy(3));
			// +8 of add-on armor on STR 3.
			expect([attribute(s, 'AGI'), attribute(s, 'REA')]).toEqual([3, 2]);
			expect(s.derived.armor).toBe(15);
			expect(JSON.stringify(s.attributes)).toContain('Armor too heavy for STR');
		});
		it('spares the strong', () => {
			const s = sheetOf(heavy(6, 2));
			expect([attribute(s, 'AGI'), attribute(s, 'REA')]).toEqual([5, 4]);
		});
	});

	describe('skillsofts', () => {
		const wired = (soft: object[]) =>
			sheetOf({
				attributes: attrs({ AGI: 4, LOG: 3 }),
				skills: [skill('Pistols', 1)],
				cyberware: [
					{
						id: 'w',
						name: 'Skillwires',
						rating: 3,
						grade: 'Standard',
						gear: [],
						children: []
					},
					{ id: 'j', name: 'Skilljack', rating: 4, grade: 'Standard' }
				],
				gear: soft as CharacterInput['gear']
			});
		it('runs an activesoft up to the skillwires', () => {
			const s = wired([
				{ id: 'a', name: 'Activesoft', rating: 6, extra: 'Pistols', equipped: true }
			]);
			expect(s.warnings).toEqual([]);
			expect(s.skills.find((x) => x.name === 'Pistols')).toMatchObject({ rating: 3, pool: 7 });
		});
		it('knows what a knowsoft and a linguasoft know', () => {
			const s = wired([
				{ id: 'k', name: 'Knowsoft', rating: 4, extra: 'Renraku', equipped: true },
				{ id: 'l', name: 'Linguasoft', rating: 2, extra: 'Sperethiel', equipped: true }
			]);
			expect(s.knowledgeSkills.map((k) => [k.name, k.category, k.rating])).toEqual([
				['Renraku', 'Professional', 4],
				['Sperethiel', 'Language', 2]
			]);
		});
		it('asks which skill they hold', () => {
			const ask = (name: string) =>
				itemPrompt(rules.find('gear', '', name)!.node, docOf({}), rules);
			expect(ask('Activesoft')).toMatchObject({ kind: 'choice', label: 'Skill' });
			expect(ask('Linguasoft')).toMatchObject({ kind: 'text', label: 'Language' });
		});
	});

	describe('vehicle weapons', () => {
		const rigged = (vehicle: string, gear: object[] = [], own: object[] = []) =>
			sheetOf({
				attributes: attrs({ AGI: 3, LOG: 5 }),
				skills: [
					{ ...skill('Gunnery', 4), specializations: [{ name: 'Ballistic' }] },
					skill('Heavy Weapons', 6)
				],
				gear: own as CharacterInput['gear'],
				vehicles: [
					{
						id: 'v',
						name: vehicle,
						gear,
						weapons: [{ id: 'w', name: 'Ingram Valiant', equipped: true }]
					}
				] as CharacterInput['vehicles']
			}).vehicles[0]!.weapons[0]!;
		const pools = (w: ReturnType<typeof rigged>) =>
			Object.fromEntries(w.operations!.map((x) => [x.by, x.pool]));
		const soft = {
			id: 't',
			name: '[Weapon] Targeting Autosoft',
			rating: 4,
			extra: 'Ingram Valiant',
			equipped: true
		};

		it('are fired with Gunnery, never the weapon skill', () => {
			const w = rigged('GMC Bulldog Step-Van (Van)');
			// Gunnery 4 + AGI 3 or LOG 5, + 2 for the specialization; Pilot 1 - 1 without the autosoft.
			expect(pools(w)).toEqual({ Manual: 9, Remote: 11, Pilot: 0 });
			expect(w).toMatchObject({ skill: 'Gunnery', pool: 9 });
		});
		it('let a drone shoot with its Pilot and the autosoft for the weapon', () => {
			expect(pools(rigged('GM-Nissan Doberman (Medium)'))).toEqual({ Remote: 11, Pilot: 2 });
			const w = rigged('GM-Nissan Doberman (Medium)', [soft]);
			expect(w.operations![0]).toEqual({
				by: 'Pilot',
				pool: 7,
				breakdown: [
					{ label: 'Pilot', value: 3 },
					{ label: 'Targeting autosoft', value: 4 }
				]
			});
			const other = rigged('GM-Nissan Doberman (Medium)', [{ ...soft, extra: 'Ares Alpha' }]);
			expect(pools(other).Pilot).toBe(2);
		});
		it('take the autosoft from a rigger command console', () => {
			const rcc = {
				id: 'rcc',
				name: 'Scratch-Built Junk',
				category: 'Rigger Command Consoles',
				equipped: true,
				activeCommlink: true,
				children: [soft]
			};
			expect(pools(rigged('GM-Nissan Doberman (Medium)', [], [rcc])).Pilot).toBe(7);
		});
	});

	it('leaves an incompetent character unaware of the whole group (SR5 p. 81)', () => {
		const s = sheetOf({
			attributes: attrs({ CHA: 4 }),
			skills: [skill('Con', 0), skill('Etiquette', 0)],
			qualities: [{ id: 'q', name: 'Incompetent', type: 'Negative', extra: 'Acting' }]
		});
		const pool = (n: string) => s.skills.find((k) => k.name === n)!.pool;
		expect([pool('Con'), pool('Etiquette')]).toEqual([0, 3]);
	});

	it('takes off a complex form’s fading what a stream lowers it by', () => {
		const fv = (qualities: CharacterInput['qualities']) =>
			sheetOf({
				resEnabled: true,
				attributes: { RES: { base: 5, karma: 0 } },
				complexForms: [{ id: 'c', name: 'Overdrive' }],
				qualities
			}).magic!.complexForms[0]!.fv;
		expect(fv([])).toBe('L+1');
		expect(fv([{ id: 'q', name: 'Resonant Stream: Cyberadept', type: 'Positive' }])).toBe('L-1');
	});

	describe('defense and resistance', () => {
		const fighter = (more: Partial<CharacterInput> = {}) =>
			sheetOf({
				attributes: attrs({ BOD: 4, AGI: 4, REA: 5, STR: 3, CHA: 2, INT: 4, LOG: 3, WIL: 3 }),
				skills: [
					{ ...skill('Gymnastics', 3), specializations: [{ name: 'Dodging' }] },
					skill('Unarmed Combat', 2),
					skill('Blades', 4)
				],
				weapons: [{ id: 'k', name: 'Katana', equipped: true }],
				armor: [{ id: 'j', name: 'Armor Jacket', equipped: true }],
				...more
			});
		const resist = (s: ReturnType<typeof fighter>, id: string) =>
			s.defenses.resist.find((r) => r.id === id)!;

		it('adds up the pools of the book', () => {
			const { defenses: d } = fighter();
			expect([d.attack.total, d.surprise.total]).toEqual([9, 9]);
			// Edge 2, the minimum of a human.
			expect(d.suppressive.total).toBe(7);
			expect(Object.fromEntries(d.resist.map((r) => [r.id, r.pool]))).toMatchObject({
				fire: 16,
				'direct-physical': 4,
				'direct-mana': 3,
				indirect: 16,
				detection: 6,
				'illusion-mana': 6,
				'illusion-physical': 7,
				'manipulation-mental': 6,
				'manipulation-physical': 7,
				'decrease-WIL': 6,
				'decrease-AGI': 7,
				'Toxin-Contact': 7,
				sonic: 3
			});
		});

		it('offers the interrupts the character has the skill for (SR5 p. 168)', () => {
			const { interrupts } = fighter().defenses;
			const of = (name: string) => interrupts.find((i) => i.name === name);
			expect(of('Dodge')).toMatchObject({ cost: 5, dice: 5, meleeOnly: false });
			expect(of('Block')).toMatchObject({ cost: 5, dice: 2, meleeOnly: true });
			expect(of('Parry with Katana')).toMatchObject({ dice: 4, limit: { name: 'Accuracy' } });
			expect(of('Full Defense')).toMatchObject({
				cost: 10,
				dice: 3,
				wholeTurn: true,
				suppressive: true
			});
			expect(of('Acrobatic Defender')).toBeUndefined();
			expect(fighter({ skills: [] }).defenses.interrupts.map((i) => i.name)).toEqual([
				'Full Defense'
			]);
		});

		it('knows the AP of a fall', () => {
			const s = fighter();
			expect(resist(s, 'falling')).toMatchObject({ pool: 16, armor: 12, fall: { ap: -4 } });
			expect(resist(s, 'falling').note).toContain('for each metre');
			expect(resist(s, 'fire').fall).toBeUndefined();
		});

		it('applies wounds to defending but not to resisting', () => {
			const hurt = fighter({ condition: { physical: 6, stun: 0 } } as object);
			expect(hurt.derived.woundModifier).toBe(-2);
			expect(hurt.defenses.attack.total).toBe(7);
			expect(resist(hurt, 'detection').pool).toBe(6);
		});

		it('counts resistances from qualities and gear', () => {
			const s = fighter({
				qualities: [
					{ id: 'm', name: 'Magic Resistance', type: 'Positive' },
					{ id: 't', name: 'Resistance to Pathogens/Toxins', type: 'Positive' }
				]
			});
			expect(s.warnings).toEqual([]);
			expect(resist(s, 'direct-mana').pool).toBeGreaterThan(3);
			expect(resist(s, 'Toxin-Contact').pool).toBeGreaterThan(7);
			const ai = sheetOf({ ai: true } as object);
			expect(resist(ai, 'Toxin-Contact').pool).toBeNull();
		});
	});

	describe('actions', () => {
		const actor = (more: Partial<CharacterInput> = {}) =>
			sheetOf({
				magEnabled: true,
				attributes: {
					...attrs({ AGI: 4, LOG: 4, CHA: 3, INT: 3 }),
					MAG: { base: 4, karma: 0 }
				},
				skills: [
					{ ...skill('Summoning', 3), specializations: [{ name: 'Spirits of Fire' }] },
					skill('First Aid', 2),
					skill('Medicine', 4),
					skill('Throwing Weapons', 2)
				],
				weapons: [{ id: 'k', name: 'Katana', equipped: true }],
				...more
			});
		const act = (s: ReturnType<typeof actor>, name: string) =>
			s.actions.find((a) => a.name === name)!;

		it('works out the dice, limit and threshold of an action', () => {
			const s = actor();
			expect(act(s, 'Summoning')).toMatchObject({
				group: 'Magic',
				drain: 'spirit',
				rolls: [{ name: 'Summoning', specializations: [{ name: 'Spirits of Fire', dice: 2 }] }]
			});
			expect(act(s, 'First Aid')).toMatchObject({
				group: 'Healing',
				threshold: 2,
				limit: { name: 'Mental' },
				rolls: [{ pool: 6 }]
			});
			// The better skill comes first.
			expect(act(s, 'Stabilize a dying character').rolls.map((r) => [r.name, r.pool])).toEqual([
				['Medicine', 8],
				['First Aid', 6]
			]);
			expect(act(s, 'Throw Weapon (Grenade)')).toMatchObject({
				threshold: 3,
				rolls: [{ pool: 6 }]
			});
			expect(act(s, 'Suppressive Fire')).toMatchObject({ weapon: { type: 'Ranged', dice: 0 } });
			expect(act(s, 'Quick Draw').rolls).not.toEqual([]);
			expect(act(s, 'Blitz')).toMatchObject({ group: 'Edge', edgeCost: 1, rolls: [] });
		});

		it('rolls Reaction and the best piloting skill for a vehicle test', () => {
			const s = actor({
				attributes: attrs({ REA: 5 }),
				skills: [skill('Pilot Ground Craft', 4), skill('Pilot Aircraft', 1)]
			});
			for (const name of ['Make Vehicle Test', 'Ramming', 'Stunt', 'Cut-Off']) {
				const a = act(s, name);
				expect(a.group).toBe('Vehicles');
				expect(a.rolls.map((r) => r.pool)).toEqual([9, 6]);
				// The web app finds the vehicle's limit by this.
				expect(a.test).toMatch(name === 'Stunt' ? /\[Speed or Handling\]/ : /\[Handling\]/);
			}
		});

		it('says what the errata add to an action', () => {
			const s = actor();
			const text = (name: string) => act(s, name).text;
			expect(text('Activate Focus')).toContain('Free Action (SR5 p. 318, errata)');
			expect(text('Multiple Attacks')).toContain('SR5 p. 196, errata');
		});

		it('says why an action is out of reach', () => {
			const s = actor({ magEnabled: false, attributes: attrs({ AGI: 4 }) });
			expect(act(s, 'Banish Spirit').missing).toMatch(/^Needs/);
			expect(act(s, 'Kip-Up').missing).toBe('Needs the martial arts technique Kip-Up');
			const trained = actor({
				martialArts: [
					{ id: 'a', name: 'Aikido', techniques: [{ id: 't', name: 'Kip-Up' }] }
				] as CharacterInput['martialArts']
			});
			expect(act(trained, 'Kip-Up').missing).toBeUndefined();
			expect(trained.defenses.interrupts.map((i) => i.name)).toContain('Agile Defender');
		});

		it('leaves out what other tabs and the GM roll', () => {
			const names = actor().actions.map((a) => a.name);
			expect(names.filter((n) => / IC$|^Cast Spell|Defense$/.test(n))).toEqual([]);
			expect(names.join()).not.toMatch(/[{}]/);
		});
	});
});
