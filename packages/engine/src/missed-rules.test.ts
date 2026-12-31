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
});
