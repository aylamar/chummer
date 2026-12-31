// SPDX-License-Identifier: GPL-3.0-or-later
// Adept powers that a mentor spirit or a qi focus gives, with the real records.
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { mentorQuestions, qiFocusPowers, splitPowerName, withAnswer } from './adept-powers.ts';
import { newCharacter, type CharacterInput } from './character.ts';
import { collectImprovements } from './collect.ts';
import { applyCommands } from './commands.ts';
import { characterItemInfo } from './item-info.ts';
import { itemPrompt } from './prompts.ts';
import { buildSheet } from './sheet.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe('the answers of a mentor spirit', () => {
	it('keeps each in its place', () => {
		expect(withAnswer(undefined, 1, 'Smell')).toBe(', Smell');
		expect(withAnswer('Low light, Smell', 0, 'Far, sight ')).toBe('Far  sight, Smell');
	});
	it('splits what Chummer calls a power', () => {
		const known = (n: string) => ['Improved Ability (skill)', 'Kinesics'].includes(n);
		expect(splitPowerName('Improved Ability (skill) (Gymnastics)', known)).toEqual({
			name: 'Improved Ability (skill)',
			extra: 'Gymnastics'
		});
		for (const name of ['Improved Ability (skill)', 'Kinesics', 'Unknown (thing)'])
			expect(splitPowerName(name, known)).toEqual({ name, extra: '' });
	});
});

describe.skipIf(!haveCharacters)('free adept powers, with the Chummer data', () => {
	const rules = new RulesIndex(dataBundle());
	const ctx = { rules, newId: () => 'new' };
	const attrs = (v: Record<string, number>) =>
		Object.fromEntries(Object.entries(v).map(([k, total]) => [k, { base: total - 1, karma: 0 }]));
	const adept = (doc: Partial<CharacterInput> = {}) =>
		newCharacter({
			buildMethod: 'Priority',
			metatype: { name: 'Human', category: 'Metahuman' },
			adept: true,
			magEnabled: true,
			attributes: attrs({ AGI: 4, REA: 4, INT: 3, MAG: 5 }),
			...doc
		});
	const mentor = (name: string, choices: Record<string, string>) => [
		{ id: 'm', sourceId: '', name, choices }
	];
	const sheetOf = (doc: ReturnType<typeof adept>) => {
		const { improvements, warnings } = collectImprovements(doc, rules);
		return { ...buildSheet(doc, { rules, improvements }), warnings };
	};
	const powersOf = (doc: ReturnType<typeof adept>) => sheetOf(doc).magic!.powers;
	const mystic = 'Adept: 1 free level of Mystic Armor';

	it('gives the power of a mentor spirit, with its effect, for no power points', () => {
		const doc = adept({ mentorSpirits: mentor('Mountain', { choice1: mystic }) });
		const s = sheetOf(doc);
		expect(s.magic!.powers).toMatchObject([
			{ name: 'Mystic Armor', rating: 1, points: 0, free: 1, granted: true }
		]);
		expect(s.derived.armor).toBe(1);
		expect(s.magic!.mentorPowers).toBeUndefined();
		expect(characterItemInfo(doc, rules, s)[s.magic!.powers[0]!.id]!.name).toBe('Mystic Armor');
		// A magician is not asked and gets nothing.
		const magician = { ...doc, adept: false, magician: true };
		expect(powersOf(magician)).toEqual([]);
		expect(mentorQuestions(magician, rules, [])).toEqual([]);
	});

	it('adds the free level to the levels bought, up to Magic', () => {
		const doc = (rating: number, mag = 5) =>
			adept({
				attributes: attrs({ MAG: mag }),
				mentorSpirits: mentor('Mountain', { choice1: mystic }),
				powers: [{ id: 'p', sourceId: '', name: 'Mystic Armor', rating }]
			});
		expect(powersOf(doc(2))).toMatchObject([{ id: 'p', rating: 3, points: 1, free: 1 }]);
		expect(powersOf(doc(2))[0]).not.toHaveProperty('granted');
		expect(sheetOf(doc(2)).derived.armor).toBe(3);
		expect(sheetOf(doc(2, 2)).derived.armor).toBe(2);
	});

	it('asks for the skill of Improved Ability and counts it once picked', () => {
		const name = 'Improved Ability (skill)';
		const doc = adept({
			mentorSpirits: mentor('Sea', {
				choice1: 'Adept: 1 free level of Improved Ability on an athletic skill'
			}),
			skills: [{ sourceId: '', name: 'Swimming', base: 4 }]
		});
		const [question] = sheetOf(doc).magic!.mentorPowers!;
		expect(question).toMatchObject({ choice: 1, index: 0, label: name, value: '' });
		expect(question!.options).toContain('Swimming');
		expect(question!.options).not.toContain('Pistols');
		const pick = (value: string, index = 0) =>
			applyCommands(doc, [{ type: 'setMentorPower', choice: 1, index, value }], ctx);
		const after = pick('Swimming');
		expect(after.mentorSpirits[0]!.choices!.extra1).toBe('Swimming');
		expect(powersOf(after)).toMatchObject([{ name, extra: 'Swimming', rating: 1, points: 0 }]);
		const pool = (d: typeof doc) => sheetOf(d).skills.find((s) => s.name === 'Swimming')!.pool;
		expect(pool(after)).toBe(pool(doc) + 1);
		expect(sheetOf(after).warnings).toEqual([]);
		expect(() => pick('Pistols')).toThrow('Choose one of');
		expect(() => pick('Swimming', 3)).toThrow('does not ask');
	});

	it('keeps two powers of the same name apart by what was picked', () => {
		const choice1 = 'Adept: 2 free Improved Sense powers';
		const doc = adept({ mentorSpirits: mentor('Dog', { choice1, extra1: 'Smell, Hearing' }) });
		const s = sheetOf(doc);
		expect(s.magic!.mentorPowers!.map((q) => q.value)).toEqual(['Smell', 'Hearing']);
		expect(s.magic!.powers.map((p) => p.extra)).toEqual(['Smell', 'Hearing']);
	});

	it('knows the attribute that Wolf fixes', () => {
		const choice1 = 'Adept: 2 free levels of Attribute Boost (Agility)';
		const s = sheetOf(adept({ mentorSpirits: mentor('Wolf', { choice1 }) }));
		expect(s.magic!.mentorPowers).toBeUndefined();
		expect(s.magic!.powers).toMatchObject([{ name: 'Attribute Boost', extra: 'AGI', rating: 2 }]);
	});

	it('gives the power of a bonded qi focus for its Force in quarter points', () => {
		const focus = (extra: string, rating: number, bonded = true) =>
			adept({
				gear: [
					{
						id: 'f',
						sourceId: '',
						name: 'Qi Focus',
						category: 'Foci',
						extra,
						rating,
						equipped: true,
						bonded
					}
				]
			});
		// Mystic Armor costs 0.5 a level.
		expect(powersOf(focus('Mystic Armor', 4))).toMatchObject([
			{ name: 'Mystic Armor', rating: 2, points: 0, granted: true }
		]);
		expect(sheetOf(focus('Mystic Armor', 4)).derived.armor).toBe(2);
		expect(sheetOf(focus('Mystic Armor', 4, false)).derived.armor).toBe(0);
		// Improved Reflexes costs 1.5 for the first level and 1 for each after it.
		expect(powersOf(focus('Improved Reflexes', 6))[0]).toMatchObject({ rating: 1 });
		expect(powersOf(focus('Improved Reflexes', 10))[0]).toMatchObject({ rating: 2 });
		const prompt = itemPrompt(rules.find('gear', '', 'Qi Focus')!.node, adept(), rules);
		expect(prompt).toMatchObject({ kind: 'choice', label: 'Power' });
		const options = qiFocusPowers(adept(), rules, [{ name: 'Gymnastics', totalBaseRating: 3 }]);
		expect(options).toContain('Improved Ability (skill) (Gymnastics)');
		expect(options).toContain('Mystic Armor');
	});

	it('counts Increase Reflexes for its net hits, up to 5 initiative dice', () => {
		const cast = (hits: number) =>
			sheetOf(
				adept({
					adept: false,
					magician: true,
					spells: [{ id: 's', sourceId: '', name: 'Increase Reflexes' }],
					sustained: [{ id: 'x', kind: 'Spell', objectId: 's', force: 6, netHits: hits }]
				} as Partial<CharacterInput>)
			).derived;
		expect(cast(0)).toMatchObject({ initiativeValue: 7, initiativeDice: 1 });
		expect(cast(3)).toMatchObject({ initiativeValue: 10, initiativeDice: 2 });
		expect(cast(10)).toMatchObject({ initiativeDice: 5 });
	});
});
