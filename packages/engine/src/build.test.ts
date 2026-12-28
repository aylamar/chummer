// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { buildSettings, checkBuild, priorityRow } from './build.ts';
import { newCharacter, parseCharacter, type Character } from './character.ts';
import { collectImprovements } from './collect.ts';
import { improvement, type Improvement } from './improvement.ts';
import { applyCommands, spellAllowed, wareGrades, type Command } from './commands.ts';
import { buildSheet } from './sheet.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe.skipIf(!haveCharacters)('checkBuild', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `b-${++n}` };
	const human = { name: 'Human', category: 'Metahuman' };
	const check = (doc: Character, cmds: Command[] = []) => {
		const d = applyCommands(doc, cmds, ctx);
		const { improvements } = collectImprovements(d, rules);
		return checkBuild(d, { rules, improvements, sheet: buildSheet(d, { rules, improvements }) });
	};
	const text = (doc: Character, cmds: Command[] = []) => check(doc, cmds).problems.join(' | ');

	it('finds items that are too rare wherever they are', () => {
		const records = (file: string, section: string) => rules.bundle.files[file]![section]!;
		const avail = (r: { node: { c?: { n: string; t?: string }[] } }) =>
			r.node.c?.find((c) => c.n === 'avail')?.t ?? '';
		/** The first record with a plain availability over 12. */
		const rare = (file: string, section: string) => {
			const r = records(file, section).find((x) => parseInt(avail(x)) > 12)!;
			return { id: `r-${++n}`, sourceId: r.id, name: r.name };
		};
		const gear = rare('gear.xml', 'gears');
		const gun = rare('weapons.xml', 'weapons');
		const ware = rare('cyberware.xml', 'cyberwares');
		const plain = { id: 'p', name: 'Not in the rules' };
		const human_ = newCharacter({ buildMethod: 'Karma', metatype: human });
		const tooRare = (more: object) => {
			const doc = parseCharacter({ ...human_, ...more });
			return checkBuild(doc, {
				rules,
				improvements: [],
				sheet: buildSheet(doc, { rules, improvements: [] })
			}).problems.filter((p) => p.startsWith('Availability above 12'));
		};
		const flagged = (it: { name: string }) => [`Availability above 12 at creation: ${it.name}.`];
		const mount = (more: object) => ({
			vehicles: [{ ...plain, weaponMounts: [{ ...plain, ...more }] }]
		});

		expect(tooRare({ gear: [gear] })).toEqual(flagged(gear));
		expect(tooRare({ armor: [{ ...plain, mods: [{ ...plain, gear: [gear] }] }] })).toEqual(
			flagged(gear)
		);
		expect(tooRare({ weapons: [{ ...plain, accessories: [{ ...plain, gear: [gear] }] }] })).toEqual(
			flagged(gear)
		);
		expect(tooRare({ vehicles: [{ ...plain, mods: [{ ...plain, weapons: [gun] }] }] })).toEqual(
			flagged(gun)
		);
		expect(tooRare({ vehicles: [{ ...plain, mods: [{ ...plain, cyberware: [ware] }] }] })).toEqual(
			flagged(ware)
		);
		expect(tooRare(mount({ weapons: [gun] }))).toEqual(flagged(gun));

		// What came with an item is not checked, but what was added to it is.
		expect(tooRare({ gear: [{ ...gear, includedInParent: true }] })).toEqual([]);
		expect(
			tooRare({ armor: [{ ...plain, mods: [{ ...plain, includedInParent: true, gear: [gear] }] }] })
		).toEqual(flagged(gear));
		// WeaponMount.CheckRestrictedGear leaves out the mount's mods.
		const mod = rare('vehicles.xml', 'mods');
		expect(tooRare({ vehicles: [{ ...plain, mods: [mod] }] })).toEqual(flagged(mod));
		expect(tooRare(mount({ mods: [mod] }))).toEqual([]);
	});

	it('drops karma levels above the maximum, as Chummer does on load (DoBaseFix)', () => {
		const adept = (karma: number, cyber: boolean) => {
			const d = newCharacter({ buildMethod: 'Karma', metatype: human });
			const r = check(d, [
				{ type: 'addItem', kind: 'quality', name: 'Adept' },
				{ type: 'setAttribute', abbrev: 'MAG', karma },
				...(cyber
					? [{ type: 'addItem', kind: 'cyberware', name: 'Wired Reflexes', rating: 3 } as Command]
					: [])
			]);
			return r.karmaSpent.find((x) => x.label === 'Attributes')?.karma ?? 0;
		};
		// Wired Reflexes 3 leaves Essence 1: MAG's maximum drops to 1, so only 1 of 3 levels counts.
		expect(adept(3, false)).toBeGreaterThan(adept(1, false));
		expect(adept(1, true)).toBeGreaterThan(0);
		expect(adept(3, true)).toBe(adept(1, true));
	});

	it('reads gameplay settings by name, id or build method', () => {
		const std = buildSettings(newCharacter({ buildMethod: 'Priority', metatype: human }), rules);
		expect(std).toMatchObject({ name: 'Standard', buildKarma: 25, availability: 12 });
		expect(std.bannedGrades).toContain('Betaware');
		const karma = buildSettings(newCharacter({ buildMethod: 'Karma', metatype: human }), rules);
		expect(karma).toMatchObject({ name: 'Point Buy', buildKarma: 800 });
		const street = buildSettings(
			newCharacter({ buildMethod: 'Priority', metatype: human, settings: 'Street Level' }),
			rules
		);
		expect(street.name).toBe('Street Level');
		expect(priorityRow(rules, 'Resources', 'A', 'Prime Runner')).toBeDefined();
		expect(priorityRow(rules, 'Resources', undefined)).toBeUndefined();
	});

	it('checks sum-to-ten totals and priority availability', () => {
		const d = newCharacter({ buildMethod: 'SumtoTen', metatype: human });
		const t = text(d, [
			{ type: 'setMetatype', name: 'Troll' },
			...(['metatype', 'attributes', 'special', 'skills', 'resources'] as const).map(
				(category): Command => ({ type: 'setPriority', category, value: 'A' })
			)
		]);
		expect(t).toContain('add up to 20');
		const e = text(d, [
			{ type: 'setMetatype', name: 'Troll' },
			{ type: 'setPriority', category: 'metatype', value: 'E' },
			{ type: 'setPriority', category: 'special', value: 'E' },
			{ type: 'setTalent', talent: 'Magician' }
		]);
		expect(e).toContain('Troll is not available at priority E');
		expect(e).toContain('Magician is not available at priority E');
		expect(e).toContain('Pick a priority');
	});

	it('flags karma builds that use points, and overspending', () => {
		const d = newCharacter({ buildMethod: 'Karma', metatype: human });
		const t = text(d, [
			{ type: 'setAttribute', abbrev: 'BOD', base: 2 },
			{ type: 'setSkill', name: 'Pistols', base: 2 },
			{ type: 'setNuyenKarma', karma: 500 },
			{ type: 'addItem', kind: 'cyberware', name: 'Wired Reflexes', rating: 1, grade: 'Betaware' },
			{ type: 'addItem', kind: 'weapon', name: 'Ares Alpha' },
			{ type: 'addItem', kind: 'quality', name: 'Exceptional Attribute', extra: 'AGI' },
			{ type: 'addItem', kind: 'quality', name: 'Photographic Memory' },
			{ type: 'addItem', kind: 'quality', name: 'Analytical Mind' },
			{ type: 'addItem', kind: 'quality', name: 'Ambidextrous' },
			{ type: 'addItem', kind: 'quality', name: 'Combat Paralysis' },
			{ type: 'addItem', kind: 'quality', name: 'Uncouth' },
			{ type: 'addItem', kind: 'quality', name: 'Uneducated' },
			{ type: 'addItem', kind: 'gear', name: 'Fake SIN', rating: 6, extra: 'John Doe' }
		]);
		expect(t).toContain('attributes with karma only');
		expect(t).toContain('skills with karma only');
		expect(t).toContain('can be turned into nuyen');
		expect(t).toContain('Betaware is not allowed');
		expect(t).toContain('Availability above 12');
		expect(t).toContain('Positive qualities cost');
		expect(t).toContain('Negative qualities give');
	});

	it('charges karma for specializations, contacts and knowledge beyond the free points', () => {
		const d = newCharacter({ buildMethod: 'Karma', metatype: human });
		const r = check(d, [
			{ type: 'setSkill', name: 'Pistols', karma: 2 },
			{ type: 'addSpecialization', skill: 'Pistols', name: 'Revolvers' },
			{ type: 'addContact', name: 'A', connection: 6, loyalty: 6 },
			{ type: 'addKnowledgeSkill', name: 'History', kind: 'Academic' },
			{ type: 'addItem', kind: 'spell', name: 'Heal' },
			{ type: 'addItem', kind: 'complexForm', name: 'Puppeteer' }
		]);
		const spent = Object.fromEntries(r.karmaSpent.map((s) => [s.label, s.karma]));
		expect(spent['Active skills']).toBe(2 + 4);
		expect(spent.Specializations).toBe(7);
		expect(spent.Contacts).toBe(12 - 3);
		expect(spent.Spells).toBe(5);
		expect(spent['Complex forms']).toBe(4);
		expect(r.pools.contacts).toMatchObject({ used: 12, available: 3 });
		const k = applyCommands(
			d,
			[{ type: 'addKnowledgeSkill', name: 'History', kind: 'Academic' }],
			ctx
		);
		const over = check(k, [{ type: 'setKnowledgeSkill', id: k.knowledgeSkills[0]!.id, base: 6 }]);
		expect(over.karmaSpent.find((s) => s.label === 'Extra knowledge points')?.karma).toBe(2);
	});

	it('adds Nuyen improvements and NuyenMaxBP to the starting nuyen, and charges schooling', () => {
		const d = newCharacter({ buildMethod: 'Priority', metatype: human });
		const base = check(d, [{ type: 'setNuyenKarma', karma: 10 }]);
		const rich = check(d, [
			{ type: 'addItem', kind: 'quality', name: 'Born Rich' },
			{ type: 'setNuyenKarma', karma: 20 }
		]);
		// Born Rich lets 30 karma become nuyen; without it 20 is over the limit of 10.
		expect(rich.problems.join(' ')).not.toContain('can be turned into nuyen');
		expect(rich.pools.nuyen.available - base.pools.nuyen.available).toBe(10 * 2000);
		expect(check(d, [{ type: 'setNuyenKarma', karma: 20 }]).problems.join(' ')).toContain(
			'At most 10 karma can be turned into nuyen.'
		);
		// Over the limit, only the allowed karma turns into nuyen (TotalStartingNuyen).
		expect(check(d, [{ type: 'setNuyenKarma', karma: 20 }]).pools.nuyen.available).toBe(
			base.pools.nuyen.available
		);
		const debt = check(d, [{ type: 'addItem', kind: 'quality', name: 'In Debt', rating: 1 }]);
		const { improvements } = collectImprovements(
			applyCommands(d, [{ type: 'addItem', kind: 'quality', name: 'In Debt', rating: 1 }], ctx),
			rules
		);
		const owed = improvements
			.filter((i) => i.type === 'Nuyen' && i.improvedName !== 'Stolen')
			.reduce((n, i) => n + i.value, 0);
		expect(owed).toBeGreaterThan(0);
		expect(debt.pools.nuyen.available).toBe(check(d).pools.nuyen.available + owed);
	});

	it("keeps a special attribute's saved minimum until the talent changes", () => {
		const d = applyCommands(
			newCharacter({ buildMethod: 'Priority', metatype: human }),
			[
				{ type: 'setPriority', category: 'special', value: 'C' },
				{ type: 'setTalent', talent: 'Adept' }
			],
			ctx
		);
		const minimum = (doc: Character, abbrev: string) => {
			const { improvements } = collectImprovements(doc, rules);
			return [...buildSheet(doc, { rules, improvements }).specialAttributes].find(
				(a) => a.abbrev === abbrev
			)?.metatypeMinimum;
		};
		const talent = minimum(d, 'MAG');
		d.attributes.MAG = { base: 0, karma: 0, metatypeMin: 1 };
		expect(minimum(d, 'MAG')).toBe(1);
		const again = applyCommands(d, [{ type: 'setTalent', talent: 'Adept' }], ctx);
		expect(again.attributes.MAG?.metatypeMin).toBeUndefined();
		expect(minimum(again, 'MAG')).toBe(talent);
	});

	it('checks adept power points and skills above 6', () => {
		const d = newCharacter({ buildMethod: 'Priority', metatype: human });
		const t = text(d, [
			{ type: 'setPriority', category: 'special', value: 'C' },
			{ type: 'setTalent', talent: 'Adept' },
			{ type: 'addItem', kind: 'power', name: 'Improved Reflexes', rating: 6 },
			{ type: 'setSkill', name: 'Pistols', base: 6, karma: 1 }
		]);
		expect(t).toContain('power points');
		expect(t).toContain('Pistols is above rating 6');
	});

	it('checks tradition, essence, native languages and specializations', () => {
		const d = newCharacter({ buildMethod: 'Priority', metatype: human });
		const t = text(d, [
			{ type: 'setPriority', category: 'special', value: 'C' },
			{ type: 'setTalent', talent: 'Adept' },
			{ type: 'addKnowledgeSkill', name: 'English', kind: 'Language', native: true },
			{ type: 'addKnowledgeSkill', name: 'Japanese', kind: 'Language', native: true },
			{ type: 'setSkill', name: 'Pistols', base: 3 },
			{ type: 'addSpecialization', skill: 'Pistols', name: 'Revolvers' },
			{ type: 'addSpecialization', skill: 'Pistols', name: 'Semi-Automatics' },
			{ type: 'addItem', kind: 'cyberware', name: 'Obvious Full Arm', extra: 'Left' },
			{ type: 'addItem', kind: 'cyberware', name: 'Obvious Full Arm', extra: 'Right' },
			{ type: 'addItem', kind: 'cyberware', name: 'Obvious Full Leg', extra: 'Left' },
			{ type: 'addItem', kind: 'cyberware', name: 'Obvious Full Leg', extra: 'Right' },
			{ type: 'addItem', kind: 'cyberware', name: 'Obvious Torso' },
			{ type: 'addItem', kind: 'cyberware', name: 'Bone Lacing (Titanium)' }
		]);
		expect(t).toContain('Pick a tradition.');
		expect(t).toContain('2 native languages, more than 1.');
		expect(t).toContain('Only one specialization per skill at creation: Pistols.');
		expect(t).toMatch(/Essence -?[\d.]+ is too low/);
		const fine = text(d, [
			{ type: 'setPriority', category: 'special', value: 'C' },
			{ type: 'setTalent', talent: 'Adept' },
			{ type: 'setTradition', name: 'Hermetic' },
			{ type: 'addKnowledgeSkill', name: 'English', kind: 'Language', native: true }
		]);
		expect(fine).not.toMatch(/tradition|native|specialization|Essence/);
	});

	it('limits metagenic qualities of changelings separately', () => {
		const d = newCharacter({ buildMethod: 'Karma', metatype: human });
		const metagenic: Command[] = [
			'Arcane Arrester',
			'Celerity',
			'Retractable Claws',
			'Animal Pelage (Quills)',
			'Animal Pelage (Insulating Pelt)'
		].map((name) => ({ type: 'addItem', kind: 'quality', name }));
		const t = text(d, [
			{ type: 'addItem', kind: 'quality', name: 'Changeling (Class I SURGE)' },
			...metagenic
		]);
		expect(t).toContain('Positive metagenic qualities cost 32 karma, more than 30.');
		expect(t).not.toContain('Positive qualities cost');
	});

	it('limits prototype transhuman essence', () => {
		const start = applyCommands(
			newCharacter({ buildMethod: 'Karma', metatype: human }),
			[
				{ type: 'addItem', kind: 'quality', name: 'Prototype Transhuman', extra: 'Wanted' },
				{ type: 'addItem', kind: 'cyberware', name: 'Obvious Full Arm', extra: 'Left' },
				{ type: 'addItem', kind: 'cyberware', name: 'Obvious Full Arm', extra: 'Right' }
			],
			ctx
		);
		const [left, right] = start.cyberware;
		const proto = (id: string): Command => ({
			type: 'updateItem',
			kind: 'cyberware',
			id,
			prototypeTranshuman: true
		});
		const one = applyCommands(start, [proto(left!.id)], ctx);
		const { improvements } = collectImprovements(one, rules);
		const sheet = buildSheet(one, { rules, improvements });
		expect(sheet.prototypeTranshuman).toEqual({ max: 1, used: 1 });
		expect(sheet.essence).toBe(5);
		expect(text(one)).not.toContain('Prototype transhuman');
		expect(text(one, [proto(right!.id)])).toContain(
			'Prototype transhuman ware uses 2 essence, more than 1.'
		);
		expect(() => applyCommands({ ...one, created: true }, [proto(right!.id)], ctx)).toThrow(
			'Prototype transhuman is set during creation.'
		);
		const withHand = applyCommands(
			one,
			[{ type: 'addItem', kind: 'cyberware', name: 'Obvious Hand, Modular', parentId: left!.id }],
			ctx
		);
		const hand = withHand.cyberware[0]!.children.at(-1)!;
		expect(() => applyCommands(withHand, [proto(hand.id)], ctx)).toThrow(
			'Only whole pieces of ware can be prototype transhuman.'
		);
		const none = buildSheet(start, { rules, improvements: [] });
		expect(none.prototypeTranshuman).toBeUndefined();
	});

	it('charges martial arts and techniques after the first', () => {
		const d = newCharacter({ buildMethod: 'Karma', metatype: human });
		const withArt = applyCommands(
			d,
			[{ type: 'addItem', kind: 'martialArt', name: 'Aikido' }],
			ctx
		);
		const art = withArt.martialArts[0]!;
		const technique = (name: string, parentId = art.id): Command => ({
			type: 'addItem',
			kind: 'technique',
			name,
			parentId
		});
		const two = applyCommands(
			withArt,
			[technique('Counterstrike'), technique('Throw Person')],
			ctx
		);
		const spent = (doc: Character) =>
			check(doc).karmaSpent.find((i) => i.label === 'Martial arts')?.karma ?? 0;
		expect(spent(withArt)).toBe(7);
		expect(spent(two)).toBe(12);
		expect(() => applyCommands(two, [technique('Ballestra')], ctx)).toThrow(
			'Aikido does not teach Ballestra.'
		);
		expect(() => applyCommands(two, [technique('Counterstrike')], ctx)).toThrow(
			'Counterstrike: Limit reached.'
		);
		expect(() => applyCommands(two, [technique('Called Shot (Disarm)', 'nope')], ctx)).toThrow(
			'Pick the martial art to add it to.'
		);
		const hapsum = applyCommands(
			newCharacter({ buildMethod: 'Priority', metatype: human }),
			[
				{ type: 'setPriority', category: 'special', value: 'C' },
				{ type: 'setTalent', talent: 'Adept' },
				{ type: 'addItem', kind: 'martialArt', name: 'Way of Unified Mana (Hapsum-Do)' }
			],
			ctx
		);
		expect(spent(hapsum)).toBe(15);
		// One Trick Pony comes with its quality and takes any one technique.
		const pony = applyCommands(
			d,
			[{ type: 'addItem', kind: 'martialArt', name: 'One Trick Pony' }],
			ctx
		);
		expect(spent(pony)).toBe(0);
		const ponyId = pony.martialArts[0]!.id;
		const trick = applyCommands(pony, [technique('Ballestra', ponyId)], ctx);
		expect(() => applyCommands(trick, [technique('Counterstrike', ponyId)], ctx)).toThrow(
			'One Trick Pony does not teach Counterstrike.'
		);
		const removed = applyCommands(
			two,
			[{ type: 'removeItem', kind: 'technique', id: two.martialArts[0]!.techniques[1]!.id }],
			ctx
		);
		expect(spent(removed)).toBe(7);
	});

	it('charges initiation grades and metamagics after a grade first', () => {
		const mage = applyCommands(
			newCharacter({ buildMethod: 'Priority', metatype: human }),
			[
				{ type: 'setPriority', category: 'special', value: 'A' },
				{ type: 'setTalent', talent: 'Magician' },
				{ type: 'addInitiationGrade' },
				{ type: 'addInitiationGrade', group: true }
			],
			ctx
		);
		const [one, two] = mage.initiationGrades;
		expect([one!.grade, two!.grade]).toEqual([1, 2]);
		// Schooling costs 10,000 nuyen a grade (CalculateNuyenCreateMode).
		const schooled = applyCommands(mage, [{ type: 'addInitiationGrade', schooling: true }], ctx);
		expect(check(schooled).pools.nuyen.used - check(mage).pools.nuyen.used).toBe(10000);
		const meta = (name: string, parentId = one!.id): Command => ({
			type: 'addItem',
			kind: 'metamagic',
			name,
			parentId
		});
		const spent = (doc: Character) =>
			check(doc).karmaSpent.find((i) => i.label === 'Initiation')?.karma ?? 0;
		// Grade 1: 10 + 3; grade 2 in a group: (10 + 6) * 0.9 = 14.4, rounded up.
		expect(spent(mage)).toBe(13 + 15);
		const withMeta = applyCommands(
			mage,
			[meta('Improved Astral Form'), meta('Noble Sacrifice')],
			ctx
		);
		expect(withMeta.metamagics.map((m) => [m.grade, m.paidWithKarma])).toEqual([
			[1, false],
			[1, true]
		]);
		expect(spent(withMeta)).toBe(28 + 15);
		expect(() => applyCommands(mage, [meta('Power Point')], ctx)).toThrow(
			'Power Point is not for magicians.'
		);
		expect(() => applyCommands(mage, [meta('Improved Astral Form', 'nope')], ctx)).toThrow(
			'Pick the initiation grade to add it to.'
		);
		// Centering needs its art first; arts are free and belong to a grade.
		expect(() => applyCommands(mage, [meta('Centering')], ctx)).toThrow('Art: Centering');
		const art = (parentId: string): Command => ({
			type: 'addItem',
			kind: 'art',
			name: 'Centering',
			parentId
		});
		const centered = applyCommands(mage, [art(one!.id), meta('Centering')], ctx);
		expect(centered.arts).toMatchObject([{ name: 'Centering', grade: 1 }]);
		expect(spent(centered)).toBe(28);
		expect(() => applyCommands(mage, [art('nope')], ctx)).toThrow(
			'Pick the initiation grade to add it to.'
		);
		expect(
			applyCommands(
				centered,
				[{ type: 'removeInitiationGrade' }, { type: 'removeInitiationGrade' }],
				ctx
			).arts
		).toEqual([]);
		// Taking back the top grade drops its metamagics.
		const back = applyCommands(
			withMeta,
			[meta('Reckless Necro Conjuring', two!.id), { type: 'removeInitiationGrade' }],
			ctx
		);
		expect(back.initiationGrades).toHaveLength(1);
		expect(back.metamagics.map((m) => m.name)).toEqual(['Improved Astral Form', 'Noble Sacrifice']);
		expect(() =>
			applyCommands(
				back,
				[{ type: 'removeInitiationGrade' }, { type: 'removeInitiationGrade' }],
				ctx
			)
		).toThrow('There is no grade to take back.');
		// The grade may not pass Magic.
		const many = applyCommands(
			mage,
			Array.from({ length: 5 }, () => ({ type: 'addInitiationGrade' }) as Command),
			ctx
		);
		expect(text(many)).toContain('Initiation grade 7 is higher than MAG 6.');
		expect(() =>
			applyCommands(
				newCharacter({ buildMethod: 'Karma', metatype: human }),
				[{ type: 'addInitiationGrade' }],
				ctx
			)
		).toThrow('Only awakened characters can initiate.');
		// Technomancers submerge and take echoes.
		const techno = applyCommands(
			newCharacter({ buildMethod: 'Priority', metatype: human }),
			[
				{ type: 'setPriority', category: 'special', value: 'A' },
				{ type: 'setTalent', talent: 'Technomancer' },
				{ type: 'addInitiationGrade', technomancer: true }
			],
			ctx
		);
		const echo = applyCommands(
			techno,
			[
				{
					type: 'addItem',
					kind: 'echo',
					name: 'NeuroFilter',
					parentId: techno.initiationGrades[0]!.id
				}
			],
			ctx
		);
		expect(echo.metamagics[0]).toMatchObject({ kind: 'Echo', grade: 1, paidWithKarma: false });
		expect(() => applyCommands(techno, [{ type: 'addInitiationGrade' }], ctx)).toThrow(
			'Only awakened characters can initiate.'
		);
		expect(() =>
			applyCommands(mage, [{ type: 'addInitiationGrade', technomancer: true }], ctx)
		).toThrow('Only emerged characters can submerge.');
	});

	it('charges mystic adepts karma for power points, up to Magic', () => {
		const mystic = applyCommands(
			newCharacter({ buildMethod: 'Priority', metatype: human }),
			[
				{ type: 'setPriority', category: 'special', value: 'A' },
				{ type: 'setTalent', talent: 'Mystic Adept' },
				{ type: 'setPowerPoints', value: 2 }
			],
			ctx
		);
		const spent = (doc: Character) =>
			check(doc).karmaSpent.find((i) => i.label === 'Power points')?.karma ?? 0;
		expect(spent(mystic)).toBe(10);
		const { improvements } = collectImprovements(mystic, rules);
		expect(buildSheet(mystic, { rules, improvements }).magic?.powerPoints?.available).toBe(2);
		const mag = buildSheet(mystic, { rules, improvements }).specialAttributes.find(
			(a) => a.abbrev === 'MAG'
		)!.value;
		expect(text(mystic, [{ type: 'setPowerPoints', value: mag + 1 }])).toContain(
			`${mag + 1} power points bought, more than MAG ${mag}.`
		);
		expect(() =>
			applyCommands(
				newCharacter({ buildMethod: 'Karma', metatype: human }),
				[{ type: 'setPowerPoints', value: 1 }],
				ctx
			)
		).toThrow('Only mystic adepts buy power points.');
	});

	it('applies a quality cost discount when its requirements are met', () => {
		const blind: Command = { type: 'addItem', kind: 'quality', name: 'Blind' };
		const negative = (doc: Character) =>
			check(doc).karmaSpent.find((i) => i.label === 'Negative qualities')?.karma ?? 0;
		const start = newCharacter({ buildMethod: 'Priority', metatype: human });
		expect(negative(applyCommands(start, [blind], ctx))).toBe(-15);
		// Magicians can still see astrally: Blind gives 10 karma less.
		const mage = applyCommands(
			start,
			[
				{ type: 'setPriority', category: 'special', value: 'A' },
				{ type: 'setTalent', talent: 'Magician' },
				blind
			],
			ctx
		);
		expect(negative(mage)).toBe(-5);
	});

	it('limits metamagics to those a tradition allows at each grade', () => {
		const alchemist = applyCommands(
			newCharacter({ buildMethod: 'Priority', metatype: human }),
			[
				{ type: 'setPriority', category: 'special', value: 'A' },
				{ type: 'setTalent', talent: 'Magician' },
				{ type: 'setTradition', name: "Islam [Licit Qur'anic]" },
				{ type: 'addInitiationGrade' }
			],
			ctx
		);
		const grade = alchemist.initiationGrades[0]!;
		const meta = (name: string): Command => ({
			type: 'addItem',
			kind: 'metamagic',
			name,
			parentId: grade.id
		});
		expect(() => applyCommands(alchemist, [meta('Improved Astral Form')], ctx)).toThrow(
			'Your tradition does not allow Improved Astral Form at grade 1.'
		);
		const withArt = applyCommands(
			alchemist,
			[{ type: 'addItem', kind: 'art', name: 'Centering', parentId: grade.id }, meta('Centering')],
			ctx
		);
		expect(withArt.metamagics.map((m) => m.name)).toEqual(['Centering']);
	});

	it('does not charge free, mentor and metagenic qualities', () => {
		const d = newCharacter({ buildMethod: 'Karma', metatype: human });
		const quality = (name: string): Command => ({ type: 'addItem', kind: 'quality', name });
		const positive = (doc: Character) =>
			check(doc).karmaSpent.find((i) => i.label === 'Positive qualities')?.karma ?? 0;
		// The Beast's Way gives an adept the Mentor Spirit for free.
		const adept = applyCommands(
			newCharacter({ buildMethod: 'Priority', metatype: human }),
			[
				{ type: 'setPriority', category: 'special', value: 'C' },
				{ type: 'setTalent', talent: 'Adept' }
			],
			ctx
		);
		const beast = applyCommands(adept, [quality("The Beast's Way")], ctx);
		expect(positive(beast)).toBe(positive(adept) + 20);
		const both = applyCommands(beast, [quality('Mentor Spirit')], ctx);
		expect(both.qualities.some((q) => q.name === 'Mentor Spirit')).toBe(true);
		expect(positive(both)).toBe(positive(beast));
		expect(positive(applyCommands(adept, [quality('Mentor Spirit')], ctx))).toBe(
			positive(adept) + 5
		);
		// A changeling's metagenic qualities come out of the metagenic limit, not karma; one point
		// more positive than negative costs a karma.
		const surge = applyCommands(d, [quality('Changeling (Class I SURGE)')], ctx);
		const base = positive(surge);
		const celerity = applyCommands(surge, [quality('Celerity')], ctx);
		expect(positive(celerity)).toBe(base);
		const spent = check(celerity).karmaSpent;
		expect(spent.find((i) => i.label === 'Metagenic balance')?.karma ?? 0).toBe(0);
	});

	it('applies tradition skill disables and ware grade limits', () => {
		const mage = applyCommands(
			newCharacter({ buildMethod: 'Priority', metatype: human }),
			[
				{ type: 'setPriority', category: 'special', value: 'A' },
				{ type: 'setTalent', talent: 'Magician' },
				{ type: 'setSkill', name: 'Spellcasting', base: 4 }
			],
			ctx
		);
		const pool = (doc: Character) => {
			const { improvements } = collectImprovements(doc, rules);
			return buildSheet(doc, { rules, improvements }).skills.find((s) => s.name === 'Spellcasting')!
				.pool;
		};
		expect(pool(mage)).toBeGreaterThan(0);
		const alchemist = applyCommands(
			mage,
			[{ type: 'setTradition', name: 'Islam [Islamic Alchemist]' }],
			ctx
		);
		expect(pool(alchemist)).toBe(0);

		// Grades: None is never offered, betaware and better are banned at creation, and an
		// improvement can disable grades (Regeneration takes away every bioware grade).
		const d = newCharacter({ buildMethod: 'Priority', metatype: human });
		const grades = (doc: Character, kind: 'cyberware' | 'bioware') =>
			wareGrades(doc, kind, rules, collectImprovements(doc, rules).improvements, {
				banned: buildSettings(doc, rules).bannedGrades
			});
		const cyber = grades(d, 'cyberware');
		expect(cyber).toContain('Standard');
		expect(cyber).toContain('Alphaware');
		expect(cyber).not.toContain('None');
		expect(cyber).not.toContain('Standard (Adapsin)');
		expect(cyber).not.toContain("Standard (Burnout's Way)");
		expect(cyber).not.toContain('Deltaware');
		expect(grades({ ...d, created: true }, 'cyberware')).toContain('Deltaware');
		const regen = {
			...d,
			critterPowers: [{ id: 'r', sourceId: '', name: 'Regeneration', rating: 0 }]
		} as Character;
		expect(grades(regen, 'bioware')).toEqual([]);
		expect(() =>
			applyCommands(
				regen,
				[{ type: 'addItem', kind: 'bioware', name: 'Muscle Toner', rating: 1 }],
				ctx
			)
		).toThrow('Standard is not available to this character.');
	});

	it('limits spells to the categories a tradition allows', () => {
		const mage = applyCommands(
			newCharacter({ buildMethod: 'Priority', metatype: human }),
			[
				{ type: 'setPriority', category: 'special', value: 'A' },
				{ type: 'setTalent', talent: 'Magician' },
				{ type: 'setTradition', name: 'Christian Theurgy [Westphalian]' }
			],
			ctx
		);
		const spell = (name: string): Command => ({ type: 'addItem', kind: 'spell', name });
		expect(applyCommands(mage, [spell('Manabolt'), spell('Heal')], ctx).spells).toHaveLength(2);
		expect(() => applyCommands(mage, [spell('Invisibility')], ctx)).toThrow(
			'Invisibility is not a spell this character can learn.'
		);
		const imp = (type: string, improvedName: string) =>
			({ type, improvedName, enabled: true }) as never;
		const node = (category: string, descriptor = '', range = 'LOS') => ({
			n: 'spell',
			c: [
				{ n: 'category', t: category },
				{ n: 'descriptor', t: descriptor },
				{ n: 'range', t: range }
			]
		});
		expect(
			spellAllowed(node('Rituals'), [
				imp('LimitSpellCategory', 'Combat'),
				imp('AllowSpellCategory', 'Rituals')
			])
		).toBe(true);
		expect(
			spellAllowed(node('Combat', '', 'T'), [
				imp('LimitSpellCategory', 'Health'),
				imp('AllowSpellRange', 'T')
			])
		).toBe(true);
		expect(spellAllowed(node('Combat', 'Spell'), [imp('BlockSpellDescriptor', 'Spell')])).toBe(
			false
		);
		expect(spellAllowed(node('Combat', 'Indirect'), [imp('LimitSpellDescriptor', 'Direct')])).toBe(
			false
		);
		expect(spellAllowed(node('Combat', 'Direct'), [imp('LimitSpellDescriptor', 'Direct')])).toBe(
			true
		);
	});

	it('prices contacts: family, blackmail, groups, enemies and Friends in High Places', () => {
		const d = newCharacter({ buildMethod: 'Karma', metatype: human });
		const spentOf = (r: ReturnType<typeof check>) =>
			Object.fromEntries(r.karmaSpent.map((s) => [s.label, s.karma]));
		// CHA 1: 3 free contact points.
		const family = check(d, [
			{ type: 'addContact', name: 'Mom', connection: 3, loyalty: 2, family: true, blackmail: true }
		]);
		expect(spentOf(family).Contacts).toBe(8 - 3);
		expect(family.problems).toContain('Mom costs 8 points, more than 7.');
		// A group contact is paid like a positive quality and counts towards its limit.
		const before = spentOf(check(d))['Positive qualities'] ?? 0;
		const group = check(d, [
			{ type: 'addContact', name: 'Gang', connection: 2, loyalty: 2, group: true }
		]);
		expect(spentOf(group).Contacts).toBeUndefined();
		expect(spentOf(group)['Positive qualities']).toBe(before + 4);
		// Enemies cost nothing unless the settings track them.
		const enemy: Command = {
			type: 'addContact',
			name: 'Rival',
			connection: 4,
			loyalty: 3,
			enemy: true
		};
		expect(spentOf(check(d, [enemy]))['Negative qualities']).toBeUndefined();
		// Networker: contacts cost a point less, down to 1.
		const networker = check(d, [
			{ type: 'addItem', kind: 'quality', name: 'Networker' },
			{ type: 'addContact', name: 'A', connection: 1, loyalty: 1 },
			{ type: 'addContact', name: 'B', connection: 2, loyalty: 2 }
		]);
		expect(networker.pools.contacts.used).toBe(1 + 3);
		// Friends in High Places: Connection 8+ contacts come from CHA x 4.
		const fihp = check(d, [
			{ type: 'addItem', kind: 'quality', name: 'Friends in High Places' },
			{ type: 'addContact', name: 'Exec', connection: 8, loyalty: 2 }
		]);
		expect(spentOf(fihp).Contacts).toBe(10 - 4);
		expect(fihp.problems).toContain(
			'Friends in High Places contacts over 7 points cost 10, more than 4.'
		);
		const updated = applyCommands(d, [{ type: 'addContact', name: 'X', enemy: true }], ctx);
		const c = applyCommands(
			updated,
			[{ type: 'updateContact', id: updated.contacts[0]!.id, enemy: false, group: true }],
			ctx
		).contacts[0]!;
		expect(c).toMatchObject({ type: 'Contact', group: true });
	});

	it('applies enemy karma, free quality allowances and the exceed settings', () => {
		const tweak = (o: Record<string, string>) => {
			const b = dataBundle();
			const file = b.files['settings.xml']!;
			const settings = file.settings!.map((r) =>
				r.name === 'Point Buy'
					? {
							...r,
							node: {
								...r.node,
								c: [
									...(r.node.c ?? []).filter((x) => !(x.n in o)),
									...Object.entries(o).map(([n, t]) => ({ n, t }))
								]
							}
						}
					: r
			);
			return new RulesIndex({ ...b, files: { ...b.files, 'settings.xml': { ...file, settings } } });
		};
		const run = (r: RulesIndex, cmds: Command[], extra: Improvement[] = []) => {
			const c2 = { rules: r, newId: ctx.newId };
			const d = applyCommands(newCharacter({ buildMethod: 'Karma', metatype: human }), cmds, c2);
			const improvements = [...collectImprovements(d, r).improvements, ...extra];
			const out = checkBuild(d, {
				rules: r,
				improvements,
				sheet: buildSheet(d, { rules: r, improvements })
			});
			return { ...out, spent: Object.fromEntries(out.karmaSpent.map((s) => [s.label, s.karma])) };
		};
		const enemy: Command = {
			type: 'addContact',
			name: 'Rival',
			connection: 4,
			loyalty: 3,
			enemy: true
		};
		const tracked = tweak({ enableenemytracking: 'True' });
		expect(run(tracked, [enemy]).spent['Negative qualities']).toBe(7);
		// Free allowances come off the quality karma (life modules give these).
		const free = (type: 'FreePositiveQualities' | 'FreeNegativeQualities', value: number) =>
			improvement({ type, source: 'Quality', sourceName: 'lm', value });
		const ambi: Command = { type: 'addItem', kind: 'quality', name: 'Ambidextrous' };
		expect(
			run(rules, [ambi], [free('FreePositiveQualities', 4)]).spent['Positive qualities'] ?? 0
		).toBe(0);
		const neg: Command = {
			type: 'addItem',
			kind: 'quality',
			name: 'Allergy (Uncommon, Mild)',
			extra: 'Grass'
		};
		const base = run(rules, [neg]).spent['Negative qualities']!;
		expect(
			run(rules, [neg], [free('FreeNegativeQualities', -5)]).spent['Negative qualities'] ?? 0
		).toBe(base + 5);
		// Over the limit: refused, doubled, or allowed with no bonus.
		const over = (r: RulesIndex) => run(r, [], [free('FreePositiveQualities', -30)]);
		expect(over(rules).problems).toContain('Positive qualities cost 30 karma, more than 25.');
		const doubled = over(
			tweak({ exceedpositivequalities: 'True', exceedpositivequalitiescostdoubled: 'True' })
		);
		expect(doubled.problems.join()).not.toContain('Positive qualities cost');
		expect(doubled.spent['Positive qualities']).toBe(35);
		const nobonus = run(
			tweak({ exceednegativequalities: 'True', exceednegativequalitiesnobonus: 'True' }),
			[],
			[free('FreeNegativeQualities', 30)]
		);
		expect(nobonus.problems.join()).not.toContain('Negative qualities give');
		expect(nobonus.spent['Negative qualities']).toBe(-25);
	});
});
