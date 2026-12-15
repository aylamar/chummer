// SPDX-License-Identifier: GPL-3.0-or-later
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { toNodeJson, type XmlNodeJson } from '@chummer/data';
import { parseXml, rootOf } from '@chummer/xml';
import { describe, expect, it } from 'vitest';
import { improvement } from './improvement.ts';
import {
	requirementsMet,
	testRequirement,
	type RequirementView,
	type WareItem
} from './requirements.ts';
import {
	characterFiles,
	characterText,
	haveCharacters,
	loadCharacter,
	lookup,
	requirementView
} from './test-utils/chum5.ts';

const xml = (s: string): XmlNodeJson => toNodeJson(rootOf(parseXml(s)));

const ATTRS: Record<string, { value: number; totalValue: number }> = {
	BOD: { value: 4, totalValue: 6 },
	AGI: { value: 5, totalValue: 5 },
	STR: { value: 3, totalValue: 3 },
	MAG: { value: 5, totalValue: 5 },
	ESS: { value: 6, totalValue: 6 }
};

const view = (extra: Partial<RequirementView> = {}): RequirementView => ({
	attribute: (a) => ATTRS[a],
	...extra
});

const test = (s: string, v: RequirementView = view(), o = {}) => testRequirement(xml(s), v, o).met;

const arm = (location: string, f: Partial<WareItem> = {}): WareItem => ({
	name: 'Obvious Full Arm',
	kind: 'Cyberware',
	category: 'Cyberlimb',
	location,
	rating: 0,
	...f
});

describe('testRequirement', () => {
	it('checks attributes, natural or total, and expressions', () => {
		expect(test('<attribute><name>BOD</name><total>6</total></attribute>')).toBe(true);
		expect(test('<attribute><name>BOD</name><total>6</total><natural /></attribute>')).toBe(false);
		expect(test('<attribute><name>XYZ</name><total>1</total></attribute>')).toBe(false);
		expect(
			test('<attributetotal><attributes>{BOD} + {AGI}</attributes><val>11</val></attributetotal>')
		).toBe(true);
		expect(
			test(
				'<attributetotal><attributes>{BODBase} + {AGI}</attributes><val>10</val></attributetotal>'
			)
		).toBe(false);
		expect(
			test('<attributetotal><attributes>{BOD} +</attributes><val>1</val></attributetotal>')
		).toBe(false);
	});

	it('checks mode, karma, nuyen and grades', () => {
		const v = view({
			created: true,
			careerKarma: 50,
			nuyen: 1000,
			initiateGrade: 2,
			submersionGrade: 1,
			streetCred: 3,
			notoriety: 2
		});
		expect(test('<careeronly />', v)).toBe(true);
		expect(test('<chargenonly />', v)).toBe(false);
		expect(test('<careerkarma>50</careerkarma>', v)).toBe(true);
		expect(test('<nuyen>1001</nuyen>', v)).toBe(false);
		expect(test('<initiategrade>2</initiategrade>', v)).toBe(true);
		expect(test('<submersiongrade>2</submersiongrade>', v)).toBe(false);
		expect(test('<streetcredvsnotoriety />', v)).toBe(true);
		expect(test('<onlyprioritygiven />', view({ usesPriorityTables: true }))).toBe(true);
	});

	it('checks enabled special attributes, metatypes and settings', () => {
		const v = view({
			magEnabled: true,
			metatype: 'Ork',
			metatypeId: 'id-ork',
			metatypeCategory: 'Metahuman',
			metavariant: 'Hobgoblin',
			gameplayOption: 'Standard'
		});
		expect(test('<magenabled />', v)).toBe(true);
		expect(test('<resenabled />', v)).toBe(false);
		expect(test('<depenabled />', v)).toBe(false);
		expect(test('<metatype>Ork</metatype>', v)).toBe(true);
		expect(test('<metatype>id-ork</metatype>', v)).toBe(true);
		expect(test('<metatypecategory>Metahuman</metatypecategory>', v)).toBe(true);
		expect(test('<metavariant>Hobgoblin</metavariant>', v)).toBe(true);
		expect(test('<gameplayoption>Prime Runner</gameplayoption>', v)).toBe(false);
		expect(test('<setting>Standard</setting>', v)).toBe(true);
	});

	it('checks qualities by name, id and extra, leaving out an ignored one', () => {
		const v = view({
			qualities: [
				{ name: 'Exceptional Attribute', extra: 'AGI' },
				{ name: 'Lucky', sourceId: 'ABC' }
			]
		});
		expect(test('<quality>Lucky</quality>', v)).toBe(true);
		expect(test('<quality>abc</quality>', v)).toBe(true);
		expect(test('<quality extra="AGI">Exceptional Attribute</quality>', v)).toBe(true);
		expect(test('<quality extra="BOD">Exceptional Attribute</quality>', v)).toBe(false);
		expect(test('<characterquality>Lucky</characterquality>', v, { ignoreQuality: 'Lucky' })).toBe(
			false
		);
	});

	it('checks lifestyles and their qualities', () => {
		const l = { baseLifestyle: 'Medium', qualities: [{ name: 'Gym' }] };
		const v = view({ lifestyles: [l] });
		expect(test('<lifestyle>Medium</lifestyle>', v)).toBe(true);
		expect(test('<lifestylequality>Gym</lifestylequality>', v)).toBe(true);
		const parent = { kind: 'lifestyle' as const, baseLifestyle: 'Low', qualities: [] };
		expect(test('<lifestyle>Medium</lifestyle>', v, { parent })).toBe(false);
		expect(test('<lifestylequality>Gym</lifestylequality>', v, { parent })).toBe(false);
	});

	it('counts cyberware and bioware by name, category and part of a name', () => {
		const v = view({
			cyberware: [
				arm('Left', { children: [{ ...arm(''), name: 'Cyberarm Gyromount', rating: 2 }] }),
				arm('Right'),
				{ name: 'Muscle Toner', kind: 'Bioware', category: 'Basic', rating: 2, extra: 'AGI' },
				{
					name: 'Spare Arm',
					kind: 'Cyberware',
					category: 'Cyberlimb',
					plugsIntoModularMount: 'arm'
				}
			]
		});
		expect(test('<cyberware count="2">Obvious Full Arm</cyberware>', v)).toBe(true);
		expect(test('<cyberware count="3">Obvious Full Arm</cyberware>', v)).toBe(false);
		expect(test('<cyberwarecategory>Cyberlimb</cyberwarecategory>', v)).toBe(true);
		expect(test('<cyberwarecontains>Gyro</cyberwarecontains>', v)).toBe(true);
		expect(test('<cyberwarecontains>Spare</cyberwarecontains>', v)).toBe(false);
		expect(test('<bioware rating="2">Muscle Toner</bioware>', v)).toBe(true);
		expect(test('<bioware minrating="3">Muscle Toner</bioware>', v)).toBe(false);
		expect(test('<bioware maxrating="2" select="AGI">Muscle Toner</bioware>', v)).toBe(true);
		expect(test('<bioware select="STR">Muscle Toner</bioware>', v)).toBe(false);
		expect(test('<biowarecategory>Basic</biowarecategory>', v)).toBe(true);
		expect(test('<biowarecontains>Toner</biowarecontains>', v)).toBe(true);
		const parent = { kind: 'cyberware' as const, children: v.cyberware?.[0]?.children ?? [] };
		expect(test('<cyberware sameparent="True">Cyberarm Gyromount</cyberware>', v, { parent })).toBe(
			true
		);
		expect(test('<cyberware sameparent="True">Cyberarm Gyromount</cyberware>', v)).toBe(false);
	});

	it('checks essence, overall or by grade', () => {
		const v = view({
			essence: 4.5,
			cyberware: [
				arm('Left', { grade: 'Alphaware', essence: 0.8 }),
				arm('Right', { grade: 'Standard', essence: 1 })
			]
		});
		expect(test('<ess>4.5</ess>', v)).toBe(true);
		expect(test('<ess>-4.5</ess>', v)).toBe(false);
		expect(test('<ess grade="Alphaware,Betaware">0.5</ess>', v)).toBe(true);
		expect(test('<ess grade="Standard">-1</ess>', v)).toBe(false);
	});

	it('checks magic and other owned items', () => {
		const v = view({
			metamagics: [
				{ name: 'Masking', source: 'Metamagic', forbiddenArts: ['Quickening'] },
				{ name: 'Overclocking', source: 'Echo' }
			],
			arts: [{ name: 'Invocation' }],
			martialArts: [{ name: 'Krav Maga', techniques: [{ name: 'Disarm' }] }],
			spells: [
				{ name: 'Fireball', category: 'Combat', descriptors: ['Indirect', 'Elemental'] },
				{ name: 'Stunbolt', category: 'Combat', descriptors: ['Direct'] }
			],
			powers: [{ name: 'Improved Reflexes', rating: 2 }],
			critterEnabled: true,
			critterPowers: [{ name: 'Immunity' }],
			aiPrograms: [{ name: 'Sneak' }],
			weapons: [{ name: 'Ares Predator V', specialModifications: 2 }],
			gear: [{ name: 'Commlink', rating: 3 }],
			armor: [{ name: 'Armor Jacket', mods: [{ name: 'Fire Resistance', rating: 2 }] }],
			vehicles: [{ name: 'Bike', mods: [{ name: 'Rigger Interface' }] }],
			specialModificationLimit: 3,
			tradition: { name: 'Hermetic', spiritForm: 'Possession' },
			powerNameById: (id) => (id.startsWith('aaaaaaaa') ? 'Possession' : undefined)
		});
		expect(test('<metamagic>Masking</metamagic>', v)).toBe(true);
		expect(test('<echo>Masking</echo>', v)).toBe(false);
		expect(test('<echo>Overclocking</echo>', v)).toBe(true);
		expect(test('<art>Invocation</art>', v)).toBe(true);
		expect(test('<art>Quickening</art>', v)).toBe(false);
		expect(test('<metamagicart>Masking</metamagicart>', v)).toBe(true);
		expect(test('<metamagicart>Nope</metamagicart>', v)).toBe(false);
		const ignoring = { ...v, ignoreArt: true };
		expect(test('<art>Quickening</art>', ignoring)).toBe(true);
		expect(test('<metamagicart>Quickening</metamagicart>', ignoring)).toBe(false);
		expect(test('<metamagicart>Centering</metamagicart>', ignoring)).toBe(true);
		expect(test('<martialart>Krav Maga</martialart>', v)).toBe(true);
		expect(test('<martialtechnique>Disarm</martialtechnique>', v)).toBe(true);
		expect(test('<spell>Fireball</spell>', v)).toBe(true);
		expect(test('<spellcategory><name>Combat</name><count>2</count></spellcategory>', v)).toBe(
			true
		);
		expect(test('<spelldescriptor><name>Direct</name><count>2</count></spelldescriptor>', v)).toBe(
			false
		);
		expect(test('<power rating="2">Improved Reflexes</power>', v)).toBe(true);
		expect(test('<power rating="3">Improved Reflexes</power>', v)).toBe(false);
		expect(test('<critterpower>Immunity</critterpower>', v)).toBe(true);
		expect(test('<critterpower>Immunity</critterpower>', { ...v, critterEnabled: false })).toBe(
			false
		);
		expect(test('<program>Sneak</program>', v)).toBe(true);
		expect(test('<weapon>Ares Predator V</weapon>', v)).toBe(true);
		expect(test('<gear minrating="3">Commlink</gear>', v)).toBe(true);
		expect(test('<armormod>Fire Resistance</armormod>', v)).toBe(true);
		expect(test('<vehiclemod>Rigger Interface</vehiclemod>', v)).toBe(true);
		expect(test('<specialmodificationlimit>1</specialmodificationlimit>', v)).toBe(true);
		expect(test('<specialmodificationlimit>2</specialmodificationlimit>', v)).toBe(false);
		expect(test('<tradition>Hermetic</tradition>', v)).toBe(true);
		expect(test('<traditionspiritform>Possession</traditionspiritform>', v)).toBe(true);
		expect(
			test('<traditionspiritform>aaaaaaaa-0000-0000-0000-000000000000</traditionspiritform>', v)
		).toBe(true);
		expect(test('<traditionspiritform>Materialization</traditionspiritform>', v)).toBe(false);
		expect(test('<tradition>Hermetic</tradition>', view())).toBe(false);
	});

	it('checks items on the same parent', () => {
		const v = view({ gear: [{ name: 'Sim Module' }] });
		const gear = { kind: 'gear' as const, children: [{ name: 'Sim Module' }] };
		const armor = { kind: 'armor' as const, mods: [{ name: 'Gel Packs' }] };
		const vehicle = { kind: 'vehicle' as const, mods: [{ name: 'Smuggling Compartment' }] };
		const weapon = { kind: 'weapon' as const, accessories: [{ name: 'Smartgun System' }] };
		expect(test('<gear sameparent="True">Sim Module</gear>', v, { parent: gear })).toBe(true);
		expect(test('<gear sameparent="True">Sim Module</gear>', v)).toBe(false);
		expect(test('<armormod sameparent="True">Gel Packs</armormod>', v, { parent: armor })).toBe(
			true
		);
		expect(
			test('<vehiclemod sameparent="True">Smuggling Compartment</vehiclemod>', v, {
				parent: vehicle
			})
		).toBe(true);
		expect(test('<accessory>Smartgun System</accessory>', v, { parent: weapon })).toBe(true);
		expect(test('<accessory>Smartgun System</accessory>', v)).toBe(false);
		expect(test('<weapondetails><name>x</name></weapondetails>', v)).toBe(false);
	});

	it('checks skills, specializations, totals and groups', () => {
		const v = view({
			skills: [
				{
					name: 'Pistols',
					sourceId: 'P-ID',
					rating: 4,
					totalBaseRating: 4,
					specializations: ['Revolvers']
				},
				{ name: 'Exotic Ranged Weapon (Bow)', rating: 3, totalBaseRating: 3 }
			],
			knowledgeSkills: [{ name: 'Magical Theory', rating: 5, totalBaseRating: 5 }],
			skillGroups: [{ name: 'Firearms', rating: 2 }]
		});
		expect(test('<skill><name>Pistols</name><val>4</val></skill>', v)).toBe(true);
		expect(test('<skill><id>p-id</id><val>5</val></skill>', v)).toBe(false);
		expect(test('<skill><name>Pistols</name><spec>Revolvers</spec></skill>', v)).toBe(true);
		expect(test('<skill><name>Pistols</name><spec>Tasers</spec></skill>', v)).toBe(false);
		expect(
			test('<skill><name>Exotic Ranged Weapon</name><spec>Bow</spec><val>3</val></skill>', v)
		).toBe(true);
		expect(test('<skill><name>Blades</name></skill>', v)).toBe(false);
		expect(test('<skill><name>Magical Theory</name><type /><val>5</val></skill>', v)).toBe(true);
		expect(test('<skill><name>Magical Theory</name><type /><val>6</val></skill>', v)).toBe(false);
		expect(
			test(
				'<skilltotal><skills>Pistols+Exotic Ranged Weapon (Bow)</skills><val>7</val></skilltotal>',
				v
			)
		).toBe(true);
		expect(
			test('<skilltotal><skills>Magical Theory</skills><type /><val>6</val></skilltotal>', v)
		).toBe(false);
		expect(
			test(
				'<skillgrouptotal><skillgroups>Firearms+Stealth</skillgroups><val>2</val></skillgrouptotal>',
				v
			)
		).toBe(true);
	});

	it('checks damage resistance and groups of requirements', () => {
		const v = view({
			improvements: [
				improvement({ type: 'DamageResistance', source: 'Power', sourceName: 'p', value: 2 })
			],
			magEnabled: true
		});
		expect(test('<damageresistance>8</damageresistance>', v)).toBe(true);
		expect(test('<damageresistance>9</damageresistance>', v)).toBe(false);
		expect(test('<group><magenabled /><resenabled /></group>', v)).toBe(false);
		expect(test('<grouponeof><magenabled /><resenabled /></grouponeof>', v)).toBe(true);
		expect(test('<unknownkind>1</unknownkind>', v)).toBe(false);
	});
});

describe('requirementsMet', () => {
	it('applies mode restrictions and ignore rules', () => {
		const item = xml('<quality><name>Born Rich</name><chargenonly /></quality>');
		expect(requirementsMet(item, view({ created: true })).met).toBe(false);
		expect(requirementsMet(item, view()).met).toBe(true);
		expect(requirementsMet(item, view({ created: true, ignoreRules: true })).met).toBe(true);
		const career = xml('<quality><name>X</name><careeronly /></quality>');
		expect(requirementsMet(career, view()).reasons).toEqual(['Only in career mode']);
		const prio = xml('<quality><name>Adept</name><onlyprioritygiven /></quality>');
		expect(requirementsMet(prio, view({ usesPriorityTables: true })).met).toBe(false);
		expect(requirementsMet(prio, view({ usesPriorityTables: true, created: true })).met).toBe(true);
	});

	it('limits qualities to one by default, and honours limit and includeinlimit', () => {
		const lucky = xml('<quality><id>L</id><name>Lucky</name></quality>');
		expect(requirementsMet(lucky, view({ qualities: [{ name: 'Lucky' }] })).met).toBe(false);
		expect(
			requirementsMet(lucky, view({ qualities: [{ name: 'Lucky' }] }), { ignoreQuality: 'Lucky' })
				.met
		).toBe(true);
		expect(
			requirementsMet(lucky, view({ qualities: [{ name: 'Lucky' }] }), { ignoreLimit: true }).met
		).toBe(true);
		const three = xml('<quality><name>Allergy</name><limit>3</limit></quality>');
		const two = view({ qualities: [{ name: 'Allergy' }, { name: 'Allergy' }] });
		expect(requirementsMet(three, two).met).toBe(true);
		const byStr = xml('<quality><name>Allergy</name><limit>{STR} - 2</limit></quality>');
		expect(requirementsMet(byStr, two).met).toBe(false);
		const free = xml('<quality><name>Allergy</name><limit>False</limit></quality>');
		expect(requirementsMet(free, two).met).toBe(true);
		const chargen = xml(
			'<quality><name>Allergy</name><chargenlimit>2</chargenlimit><limit>5</limit></quality>'
		);
		expect(requirementsMet(chargen, two).met).toBe(false);
		expect(requirementsMet(chargen, { ...two, created: true }).met).toBe(true);
		const include = xml(
			'<quality><id>A</id><name>Ally</name><limit>3</limit><limitwithinclusions>2</limitwithinclusions><includeinlimit><name>Friend</name></includeinlimit></quality>'
		);
		expect(requirementsMet(include, view({ qualities: [{ name: 'Friend' }] })).met).toBe(true);
		expect(
			requirementsMet(include, view({ qualities: [{ name: 'Friend' }, { name: 'Friend' }] })).met
		).toBe(false);
		const bad = xml('<quality><name>Q</name><limit>{XYZ} +</limit></quality>');
		expect(requirementsMet(bad, view({ qualities: [{ name: 'Q' }] })).met).toBe(false);
	});

	it('limits other item kinds', () => {
		const v = view({
			metamagics: [{ name: 'Masking', source: 'Metamagic' }],
			arts: [{ name: 'Invocation' }],
			enhancements: [{ name: 'E' }],
			powers: [{ name: 'P' }],
			critterPowers: [{ name: 'C' }],
			martialArts: [{ name: 'M', techniques: [{ name: 'T' }] }],
			lifestyles: [{ baseLifestyle: 'Low', qualities: [{ name: 'Gym' }] }]
		});
		const one = (tag: string, name: string) =>
			requirementsMet(xml(`<${tag}><name>${name}</name><limit>1</limit></${tag}>`), v).met;
		expect(one('metamagic', 'Masking')).toBe(false);
		expect(one('echo', 'Masking')).toBe(false);
		expect(one('art', 'Invocation')).toBe(false);
		expect(one('enhancement', 'E')).toBe(false);
		expect(one('power', 'P')).toBe(false);
		expect(one('critterpower', 'C')).toBe(false);
		expect(one('martialart', 'M')).toBe(false);
		expect(requirementsMet(xml('<technique><name>T</name></technique>'), v).met).toBe(false);
		expect(
			requirementsMet(xml('<technique><name>T</name></technique>'), v, {
				parent: { kind: 'martialart', techniques: [] }
			}).met
		).toBe(true);
		expect(
			requirementsMet(xml('<lifestylequality><name>Gym</name></lifestylequality>'), v).met
		).toBe(false);
		expect(
			requirementsMet(
				xml('<lifestylequality><name>Gym</name><allowmultiple /></lifestylequality>'),
				v
			).met
		).toBe(true);
		expect(
			requirementsMet(xml('<lifestylequality><name>Gym</name></lifestylequality>'), v, {
				parent: { kind: 'lifestyle', baseLifestyle: 'Low', qualities: [] }
			}).met
		).toBe(true);
		expect(one('spell', 'Anything')).toBe(true);
	});

	it('limits cyberware per side and with inclusions', () => {
		const v = view({ cyberware: [arm('Left'), arm('Right', { modularEquipped: false })] });
		const item = xml('<cyberware><name>Obvious Full Arm</name><limit>{arm}</limit></cyberware>');
		expect(requirementsMet(item, v, { location: 'Left' }).met).toBe(false);
		expect(requirementsMet(item, v, { location: 'Right' }).met).toBe(true);
		const limbs = { ...v, limbCount: () => 2 };
		expect(requirementsMet(item, limbs).met).toBe(true);
		const grouped = xml(
			'<cyberware><name>Obvious Full Arm</name><limit>2</limit><includeinlimit><name>Obvious Lower Arm</name></includeinlimit></cyberware>'
		);
		const mixed = view({ cyberware: [arm('Left'), arm('Right', { name: 'Obvious Lower Arm' })] });
		expect(requirementsMet(grouped, mixed).met).toBe(false);
		expect(requirementsMet(grouped, mixed, { location: 'Left' }).met).toBe(true);
		const modular = view({ cyberware: [arm('Left', { plugsIntoModularMount: 'arm' })] });
		expect(requirementsMet(grouped, modular).met).toBe(true);
	});

	it('uses forbidden and required lists from real qualities', () => {
		const adept = lookup('qualities.xml', 'Adept');
		const ghoul = lookup('qualities.xml', 'Infected: Ghoul (Human)');
		if (!adept || !ghoul) return;
		const magician = view({ qualities: [{ name: 'Magician' }] });
		expect(requirementsMet(adept, magician)).toEqual({
			met: false,
			reasons: ['Forbidden: Quality: Magician']
		});
		expect(requirementsMet(adept, view()).met).toBe(true);
		expect(requirementsMet(ghoul, view({ metatype: 'Elf' })).reasons).toEqual([
			'One of: Metatype: Human'
		]);
		expect(requirementsMet(ghoul, view({ metatype: 'Human' })).met).toBe(true);
		const allOf = xml(
			'<quality><name>Q</name><required><allof><magenabled /><resenabled /><metatype>Elf</metatype></allof></required></quality>'
		);
		expect(requirementsMet(allOf, view({ magEnabled: true })).reasons).toEqual([
			'All of: Resonance enabled, Metatype: Elf'
		]);
	});
});

describe.skipIf(!haveCharacters)(
	'sample characters meet the requirements of their qualities',
	() => {
		it('passes for nearly every selected quality', () => {
			const rows: string[] = [];
			let total = 0;
			let met = 0;
			for (const file of characterFiles()) {
				const ch = loadCharacter(file);
				const v = requirementView(ch);
				const qualities =
					ch.c?.find((c) => c.n === 'qualities')?.c?.filter((c) => c.n === 'quality') ?? [];
				for (const q of qualities) {
					if (characterText(q, 'qualitysource') !== 'Selected') continue;
					const name = characterText(q, 'name') ?? '';
					const node = lookup('qualities.xml', name);
					if (!node) continue;
					// Already taken: skip the limit and the creation-only check, as Chummer does on load.
					const r = requirementsMet(
						node,
						{ ...v, created: false, usesPriorityTables: false },
						{
							ignoreLimit: true
						}
					);
					total++;
					if (r.met) met++;
					else rows.push(`| ${file} | ${name} | ${r.reasons.join('; ')} |`);
				}
			}
			const pct = total ? (100 * met) / total : 100;
			const dir = resolve(import.meta.dirname, '../reports');
			mkdirSync(dir, { recursive: true });
			writeFileSync(
				resolve(dir, 'requirements-accuracy.md'),
				[
					'# Quality requirements on the sample characters',
					'',
					`${met} of ${total} selected qualities meet their requirements (${pct.toFixed(1)}%).`,
					'Misses are usually data that changed since the character was saved.',
					'',
					'| Character | Quality | Unmet |',
					'| --- | --- | --- |',
					...rows,
					''
				].join('\n')
			);
			expect(total).toBeGreaterThan(100);
			expect(pct).toBeGreaterThanOrEqual(90);
		});
	}
);
