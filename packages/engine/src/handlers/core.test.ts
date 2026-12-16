// SPDX-License-Identifier: GPL-3.0-or-later
// Hand-ported handlers, each run on a bonus taken from Chummer's data files.
import { describe, expect, it } from 'vitest';
import type { XmlNodeJson } from '@chummer/data';
import { createImprovements, type BonusInput } from '../bonus.ts';
import type { Improvement } from '../improvement.ts';
import { haveCharacters, lookup } from '../test-utils/chum5.ts';
import './index.ts';

const el = (
	n: string,
	inner?: string | XmlNodeJson[],
	a?: Record<string, string>
): XmlNodeJson => ({
	n,
	...(a ? { a } : {}),
	...(typeof inner === 'string' ? { t: inner } : inner ? { c: inner } : {})
});
const run = (node: XmlNodeJson, input: Partial<BonusInput> = {}) =>
	createImprovements(el('bonus', [node]), {
		source: 'Cyberware',
		sourceName: 'c1',
		rating: 1,
		...input
	});
const brief = (i: Improvement) => {
	const o: Record<string, unknown> = { type: i.type, name: i.improvedName };
	for (const k of [
		'uniqueName',
		'value',
		'min',
		'max',
		'augmented',
		'augmentedMax',
		'condition',
		'target',
		'exclude'
	] as const)
		if (i[k]) o[k] = i[k];
	if (i.rating !== 1) o.rating = i.rating;
	if (i.addToRating) o.addToRating = true;
	return o;
};
const imps = (node: XmlNodeJson, input: Partial<BonusInput> = {}) =>
	run(node, input).improvements.map(brief);

describe('attribute handlers', () => {
	it('specificattribute (Muscle Replacement)', () => {
		expect(
			imps(el('specificattribute', [el('name', 'STR'), el('val', 'Rating')]), { rating: 3 })
		).toEqual([{ type: 'Attribute', name: 'STR', augmented: 3 }]);
		expect(
			imps(
				el('specificattribute', [
					el('name', 'REA', { precedence: '0' }),
					el('val', 'Rating'),
					el('affectbase')
				]),
				{ rating: 2 }
			)
		).toEqual([{ type: 'Attribute', name: 'REABase', uniqueName: 'precedence0', augmented: 2 }]);
		const r = run(el('specificattribute', [el('name', 'AGI'), el('max', '7-natural')]));
		expect(r.improvements[0]!.max).toBe(7);
		expect(r.warnings).toHaveLength(1);
	});

	it('selectattribute and selectattributes use the stored choice', () => {
		expect(imps(el('selectattribute', [el('val', '1')]), { forcedValue: 'AGI' })).toEqual([
			{ type: 'Attribute', name: 'AGI', augmented: 1 }
		]);
		expect(imps(el('selectattribute', [el('attribute', 'WIL'), el('max', '1')]))).toEqual([
			{ type: 'Attribute', name: 'WIL', max: 1 }
		]);
		expect(run(el('selectattribute', [el('max', '1')])).warnings).toEqual([
			'selectattribute needs a choice'
		]);
		const multi = run(
			el('selectattributes', [
				el('selectattribute', [el('max', '1')]),
				el('selectattribute', [el('max', '1')]),
				el('selectattribute', [el('max', '1')])
			]),
			{ forcedValue: 'BOD, STR' }
		);
		expect(multi.improvements.map((i) => i.improvedName)).toEqual(['BOD', 'STR']);
		expect(multi.selectedValue).toBe('BOD, STR');
		expect(multi.warnings).toEqual(['selectattributes needs a choice']);
	});

	it('enableattribute and enabletab', () => {
		expect(imps(el('enableattribute', [el('name', 'mag')]))).toEqual([
			{ type: 'Attribute', name: 'MAG', uniqueName: 'enableattribute', rating: 0 }
		]);
		expect(imps(el('enableattribute', [el('name', 'STR')]))).toEqual([]);
		expect(
			imps(el('enabletab', [el('name', 'magician'), el('name', 'adept'), el('name', 'unknown')]))
		).toEqual([
			{ type: 'SpecialTab', name: 'Magician', uniqueName: 'enabletab', rating: 0 },
			{ type: 'SpecialTab', name: 'Adept', uniqueName: 'enabletab', rating: 0 }
		]);
	});
});

describe('skill handlers', () => {
	it('specificskill with all parts', () => {
		expect(
			imps(
				el(
					'specificskill',
					[
						el('name', 'Perception'),
						el('bonus', '2'),
						el('max', '1'),
						el('misceffect', 'x'),
						el('disablespecializationeffects'),
						el('condition', 'c')
					],
					{ precedence: '1' }
				)
			)
		).toEqual([
			{ type: 'Skill', name: 'Perception', uniqueName: 'precedence1', value: 2, condition: 'c' },
			{
				type: 'DisableSpecializationEffects',
				name: 'Perception',
				uniqueName: 'precedence1',
				condition: 'c'
			},
			{ type: 'Skill', name: 'Perception', uniqueName: 'precedence1', max: 1, condition: 'c' },
			{ type: 'Skill', name: 'Perception', uniqueName: 'precedence1', target: 'x', condition: 'c' }
		]);
	});

	it('selectskill, skillcategory, skillgroup, unlockskills, hardwires, weaponskillaccuracy', () => {
		expect(
			imps(
				el('selectskill', [
					el('val', '2'),
					el('max', '1'),
					el('applytorating', 'True'),
					el('disablespecializationeffects', 'True')
				]),
				{ forcedValue: 'Pistols' }
			)
		).toEqual([
			{ type: 'Skill', name: 'Pistols', value: 2, addToRating: true },
			{ type: 'DisableSpecializationEffects', name: 'Pistols' },
			{ type: 'Skill', name: 'Pistols', max: 1, addToRating: true }
		]);
		expect(
			run(el('selectskill', [el('val', '1')]), { forcedValue: '+2 to a Combat Skill' }).warnings
		).toHaveLength(1);
		expect(
			imps(
				el('skillcategory', [
					el('name', 'Social Active'),
					el('bonus', '1'),
					el('exclude', 'Intimidation')
				])
			)
		).toEqual([
			{ type: 'SkillCategory', name: 'Social Active', value: 1, exclude: 'Intimidation' }
		]);
		expect(imps(el('skillgroup', [el('bonus', '1')]))).toEqual([]);
		expect(imps(el('addmetamagic', 'Exorcism', { forced: 'True' }))).toEqual([
			{ type: 'Metamagic', name: 'Exorcism' }
		]);
		expect(imps(el('addmetamagic', ' '))).toEqual([]);
		expect(
			imps(el('weaponspecificdice', 'Rating', { type: 'Melee' }), {
				forcedValue: 'Katana',
				rating: 4
			})
		).toEqual([{ type: 'WeaponSpecificDice', name: 'Katana', value: 4 }]);
		expect(run(el('weaponspecificdice', 'Rating')).warnings).toHaveLength(1);
		expect(imps(el('weaponaccuracy', [el('name', '[contains]Fangs'), el('value', '2')]))).toEqual([
			{ type: 'WeaponAccuracy', name: '[contains]Fangs', value: 2 }
		]);
		expect(
			imps(
				el('replaceattributes', [
					el('replaceattribute', [
						el('name', 'BOD'),
						el('min', '6'),
						el('max', '12'),
						el('aug', '16')
					]),
					el('replaceattribute', [el('min', '1')])
				])
			)
		).toEqual([{ type: 'ReplaceAttribute', name: 'BOD', min: 6, max: 12, augmentedMax: 16 }]);
		expect(
			imps(el('skillattribute', [el('name', 'AGI', { precedence: '0' }), el('bonus', '-2')]))
		).toEqual([{ type: 'SkillAttribute', name: 'AGI', uniqueName: 'precedence0', value: -2 }]);
		expect(imps(el('skilllinkedattribute', [el('name', 'REA'), el('bonus', '1')]))).toEqual([
			{ type: 'SkillLinkedAttribute', name: 'REA', value: 1 }
		]);
		expect(
			imps(el('addskillspecialization', [el('skill', 'Etiquette'), el('spec', 'Moroccan')]))
		).toEqual([{ type: 'SkillSpecialization', name: 'Etiquette', uniqueName: 'Moroccan' }]);
		expect(imps(el('addskillspecialization', [el('skill', 'Etiquette')]))).toEqual([]);
		expect(
			imps(
				el('addskillspecializationoption', [
					el('skills', [el('skill', 'Blades'), el('skill', 'Clubs')]),
					el('spec', 'Parrying')
				])
			)
		).toEqual([
			{ type: 'SkillSpecializationOption', name: 'Blades', uniqueName: 'Parrying' },
			{ type: 'SkillSpecializationOption', name: 'Clubs', uniqueName: 'Parrying' }
		]);
		expect(
			imps(el('addskillspecializationoption', [el('skill', 'Unarmed Combat'), el('spec', 'Kicks')]))
		).toEqual([{ type: 'SkillSpecializationOption', name: 'Unarmed Combat', uniqueName: 'Kicks' }]);
		expect(imps(el('spelldicepool', [el('name', 'Heal'), el('val', '2')]))).toEqual([
			{ type: 'SpellDicePool', name: 'Heal', value: 2 }
		]);
		expect(imps(el('spellcategorydrain', [el('category', 'Combat'), el('val', '-1')]))).toEqual([
			{ type: 'SpellCategoryDrain', name: 'Combat', value: -1 }
		]);
		expect(run(el('spellcategorydrain', [el('val', '-1')])).warnings).toHaveLength(1);
		expect(imps(el('spelldescriptordamage', [el('descriptor', 'Direct'), el('val', '2')]))).toEqual(
			[{ type: 'SpellDescriptorDamage', name: 'Direct', value: 2 }]
		);
		expect(imps(el('unlockskills', 'Magician', { name: 'x' }))).toEqual([
			{ type: 'SpecialSkills', name: 'Magician', target: 'x' }
		]);
		expect(imps(el('unlockskills', 'Adept,Magician'), { forcedValue: 'Magician' })).toEqual([
			{ type: 'SpecialSkills', name: 'Magician' }
		]);
		expect(imps(el('unlockskills', ''))).toEqual([]);
		expect(imps(el('hardwires', 'Rating'), { forcedValue: 'Pistols', rating: 3 })).toEqual([
			{ type: 'Hardwire', name: 'Pistols', uniqueName: 'Pistols', value: 3 }
		]);
		expect(imps(el('hardwires', '1'), { forcedValue: 'Exotic Ranged Weapon (Gun)' })).toEqual([
			{ type: 'Hardwire', name: 'Exotic Ranged Weapon (Gun)', value: 1 }
		]);
		expect(imps(el('weaponskillaccuracy', [el('name', 'Longarms'), el('value', '1')]))).toEqual([
			{ type: 'WeaponSkillAccuracy', name: 'Longarms', value: 1 }
		]);
	});
});

describe('combat and other handlers', () => {
	it('armor family with precedence and groups', () => {
		expect(imps(el('armor', '2', { group: '1' }))).toEqual([
			{ type: 'Armor', name: '', uniqueName: 'group1', value: 2 }
		]);
		expect(imps(el('dodge', '1', { precedence: '0' }))).toEqual([
			{ type: 'Dodge', name: '', uniqueName: 'precedence0', value: 1 }
		]);
	});

	it('focus binding karma cost and multiplier', () => {
		const node = (n: string, extra?: string) =>
			el(n, [
				el('name', 'Qi Focus'),
				el('val', '-2'),
				...(extra ? [el('extracontains', extra)] : [])
			]);
		expect(imps(node('focusbindingkarmacost', 'Improved Ability (skill) (Pistols)'))).toEqual([
			{
				type: 'FocusBindingKarmaCost',
				name: 'Qi Focus',
				value: -2,
				target: 'Improved Ability (skill) (Pistols)'
			}
		]);
		expect(imps(node('focusbindingkarmamultiplier'))).toEqual([
			{ type: 'FocusBindingKarmaMultiplier', name: 'Qi Focus', value: -2 }
		]);
	});

	it('initiative dice use the element name as unique name', () => {
		expect(imps(el('initiativepass', '2'))).toEqual([
			{ type: 'InitiativeDice', name: '', uniqueName: 'initiativepass', value: 2 }
		]);
		expect(imps(el('initiativedice', '1', { precedence: '1' }))).toEqual([
			{ type: 'InitiativeDice', name: '', uniqueName: 'precedence1', value: 1 }
		]);
		expect(imps(el('matrixinitiativedice', '1'))).toEqual([
			{ type: 'MatrixInitiativeDice', name: '', uniqueName: 'matrixinitiativepass', value: 1 }
		]);
	});

	it('condition monitor parts', () => {
		expect(
			imps(
				el('conditionmonitor', [
					el('physical', '1'),
					el('stun', '2'),
					el('threshold', '1', { precedence: '0' }),
					el('thresholdoffset', '1'),
					el('overflow', '1')
				])
			)
		).toEqual([
			{ type: 'PhysicalCM', name: '', value: 1 },
			{ type: 'StunCM', name: '', value: 2 },
			{ type: 'CMThreshold', name: '', uniqueName: 'precedence0', value: 1 },
			{ type: 'CMThresholdOffset', name: '', value: 1 },
			{ type: 'CMOverflow', name: '', value: 1 }
		]);
	});

	it('limit modifiers, weapon categories and movement', () => {
		expect(
			imps(
				el('limitmodifier', [el('limit', 'Social'), el('value', '1'), el('condition', 'Visible')])
			)
		).toEqual([
			{ type: 'LimitModifier', name: 'Social', value: 1, condition: 'Visible', rating: 0 }
		]);
		expect(imps(el('weaponcategorydice', [el('name', 'Bows'), el('bonus', '1')]))).toEqual([
			{ type: 'WeaponCategoryDice', name: 'Bows', value: 1 }
		]);
		expect(
			imps(el('weaponcategorydv', [el('selectskill', [])]), { forcedValue: 'Blades' })
		).toEqual([{ type: 'WeaponCategoryDV', name: 'Blades' }]);
		expect(imps(el('movementreplace', [el('speed', 'run'), el('val', '8')]))).toEqual([
			{ type: 'RunSpeed', name: 'Ground', value: 8 },
			{ type: 'RunSpeed', name: 'Swim', value: 8 },
			{ type: 'RunSpeed', name: 'Fly', value: 8 }
		]);
		expect(
			imps(el('movementreplace', [el('speed', 'sprint'), el('category', 'Swim'), el('val', '2')]))
		).toEqual([{ type: 'SprintSpeed', name: 'Swim', value: 2 }]);
		expect(
			imps(el('walkmultiplier', [el('category', 'Ground'), el('val', '1'), el('percent', '50')]))
		).toEqual([
			{ type: 'WalkMultiplier', name: 'Ground', value: 1 },
			{ type: 'WalkMultiplierPercent', name: 'Ground', value: 50 }
		]);
		expect(imps(el('sprintbonus', [el('val', '1')]))).toEqual([]);
	});

	it('choices, links and misc', () => {
		const f = { forcedValue: 'Choice' };
		expect(imps(el('selectrestricted'), f)).toEqual([{ type: 'Restricted', name: 'Choice' }]);
		expect(imps(el('selecttradition'), f)).toEqual([{ type: 'Tradition', name: 'Choice' }]);
		expect(imps(el('selectmentorspirit'), f)).toEqual([
			{ type: 'MentorSpirit', name: '', uniqueName: 'Choice' }
		]);
		expect(imps(el('selectparagon'), f)).toEqual([
			{ type: 'Paragon', name: '', uniqueName: 'Choice' }
		]);
		expect(imps(el('selectweapon'), f)).toEqual([{ type: 'Text', name: 'Choice' }]);
		expect(imps(el('selectarmor'), f)).toEqual([{ type: 'Text', name: 'Choice' }]);
		expect(
			imps(el('addqualities', [el('addquality', 'A'), el('addquality', 'B', { rating: '2' })]))
		).toHaveLength(3);
		expect(imps(el('selectquality'))).toEqual([{ type: 'SpecificQuality', name: '' }]);
		expect(imps(el('addgear'))).toEqual([{ type: 'Gear', name: '' }]);
		expect(imps(el('addweapon'))).toEqual([{ type: 'Weapon', name: '' }]);
		expect(
			imps(
				el('addcontact', [el('forcedloyalty', '3'), el('free', 'True'), el('forcegroup', 'True')])
			).map((i) => i.type)
		).toEqual(['AddContact', 'ContactForcedLoyalty', 'ContactMakeFree', 'ContactForceGroup']);
		expect(imps(el('prototypetranshuman', '1'), { rating: 2 })).toEqual([
			{ type: 'PrototypeTranshuman', name: '1', rating: 2 }
		]);
		expect(
			imps(el('addlimb', [el('limbslot', 'arm'), el('val', '1')], { precedence: '0' }))
		).toEqual([{ type: 'AddLimb', name: 'arm', uniqueName: 'precedence0', value: 1 }]);
		expect(imps(el('restrictedgear', '24'))).toEqual([
			{ type: 'RestrictedGear', name: '', value: 24 }
		]);
		expect(imps(el('restrictedgear', [el('availability', '12'), el('amount', '2')]))).toEqual([
			{ type: 'RestrictedGear', name: '', value: 12, rating: 2 }
		]);
		expect(imps(el('spellcategory', [el('name', 'Detection'), el('val', '2')]))).toEqual([
			{ type: 'SpellCategory', name: 'Detection', value: 2 }
		]);
		expect(imps(el('cyberseeker', 'BOX'))).toEqual([{ type: 'Seeker', name: 'BOX', rating: 0 }]);
		expect(imps(el('lifestylecost', '10', { lifestyle: 'Low', condition: 'c' }))).toEqual([
			{ type: 'LifestyleCost', name: 'Low', value: 10, condition: 'c' }
		]);
		expect(imps(el('drainvalue', '-1'))).toEqual([{ type: 'DrainValue', name: '', value: -1 }]);
		expect(imps(el('fadingvalue', '-1', { specific: 'x' }))).toEqual([
			{ type: 'FadingValue', name: 'x', value: -1 }
		]);
		expect(imps(el('reach', '1', { name: 'Claws' }))).toEqual([
			{ type: 'Reach', name: 'Claws', value: 1 }
		]);
		expect(imps(el('qualitylevel', '2', { group: 'SINner' }))).toEqual([
			{ type: 'QualityLevel', name: 'SINner', value: 2 }
		]);
		expect(imps(el('nuyenamt', '5000', { condition: 'Stolen' }))).toEqual([
			{ type: 'Nuyen', name: 'Stolen', value: 5000 }
		]);
		expect(imps(el('softweave'))).toEqual([
			{ type: 'SoftWeave', name: '', uniqueName: 'softweave' }
		]);
		expect(imps(el('smartlink', '2'))).toEqual([
			{ type: 'Smartlink', name: '', uniqueName: 'smartlink', value: 2 }
		]);
		expect(
			imps(el('livingpersona', [el('devicerating', 'Rating'), el('firewall', '-1')]), { rating: 2 })
		).toEqual([
			{ type: 'LivingPersonaDeviceRating', name: '+2' },
			{ type: 'LivingPersonaFirewall', name: '-1' }
		]);
	});
});

describe.skipIf(!haveCharacters)('adept power handlers with real data', () => {
	it('specificpower counts levels only for leveled powers', () => {
		const p = (name: string, val: string) =>
			imps(el('specificpower', [el('name', name), el('val', val)]), { lookup });
		expect(p('Combat Sense', '2')).toEqual([
			{ type: 'AdeptPowerFreeLevels', name: 'Combat Sense', rating: 2 }
		]);
		expect(p('Astral Perception', '3')).toEqual([
			{ type: 'AdeptPowerFreeLevels', name: 'Astral Perception' }
		]);
		expect(
			imps(el('specificpower', [el('name', 'Combat Sense')]), { flags: { adept: false } })
		).toEqual([]);
		expect(imps(el('specificpower', [el('val', '1')]))).toEqual([]);
		expect(
			imps(el('specificpower', [el('name', 'Killing Hands'), el('pointsperlevel', '0.5')]), {
				lookup
			})
		).toEqual([{ type: 'AdeptPowerFreePoints', name: 'Killing Hands' }]);
	});

	it('selectpowers takes one stored choice per prompt', () => {
		const r = run(
			el('selectpowers', [
				el('selectpower', [el('val', '2')]),
				el('selectpower', [el('val', '1'), el('pointsperlevel', '1')])
			]),
			{
				forcedValue: 'Combat Sense',
				lookup
			}
		);
		expect(r.improvements.map(brief)).toEqual([
			{ type: 'AdeptPowerFreeLevels', name: 'Combat Sense', rating: 2 }
		]);
		expect(r.warnings).toEqual(['selectpowers needs a choice']);
		expect(imps(el('selectpowers', []), { flags: { adept: false } })).toEqual([]);
	});
});

describe('life module handlers', () => {
	const kinds = (r: ReturnType<typeof run>) => r.improvements.map(brief);

	it('attributelevel takes a name, the only option, or the stored choice', () => {
		expect(kinds(run(el('attributelevel', [el('name', 'LOG')])))).toEqual([
			{ type: 'Attributelevel', name: 'LOG', value: 1 }
		]);
		const options = el('options', [el('a', 'ESS'), el('b', 'BOD')]);
		expect(kinds(run(el('attributelevel', [options, el('val', '2')])))).toEqual([
			{ type: 'Attributelevel', name: 'BOD', value: 2 }
		]);
		const two = el('options', [el('a', 'STR'), el('b', 'BOD')]);
		expect(run(el('attributelevel', [two])).warnings).toEqual(['attributelevel needs a choice']);
		const picked = run(el('attributelevel', [two]), { forcedValue: 'STR' });
		expect(kinds(picked)).toEqual([{ type: 'Attributelevel', name: 'STR', value: 1 }]);
		expect(picked.selectedValue).toBe('STR');
	});

	it('skilllevel and skillgrouplevel take a name or a choice', () => {
		expect(kinds(run(el('skilllevel', [el('name', 'Etiquette'), el('val', '2')])))).toEqual([
			{ type: 'SkillLevel', name: 'Etiquette', value: 2 }
		]);
		const select = el('selectskill', []);
		expect(run(el('skilllevel', [select])).warnings).toEqual(['skilllevel needs a choice']);
		expect(kinds(run(el('skilllevel', [select]), { forcedValue: 'Pistols' }))).toEqual([
			{ type: 'SkillLevel', name: 'Pistols', value: 1 }
		]);
		expect(run(el('skilllevel', [])).warnings).toEqual(['skilllevel without a skill']);

		expect(kinds(run(el('skillgrouplevel', [el('name', 'Athletics')])))).toEqual([
			{ type: 'SkillGroupLevel', name: 'Athletics', value: 1 }
		]);
		const group = el('selectskillgroup', []);
		expect(run(el('skillgrouplevel', [group])).warnings).toEqual([
			'skillgrouplevel needs a choice'
		]);
		expect(kinds(run(el('skillgrouplevel', [group]), { forcedValue: 'Stealth' }))).toEqual([
			{ type: 'SkillGroupLevel', name: 'Stealth', value: 1 }
		]);
	});

	it('knowledgeskilllevel gives free points, or levels in a chosen skill', () => {
		expect(kinds(run(el('knowledgeskilllevel', [el('group', 'Street'), el('val', '2')])))).toEqual([
			{ type: 'FreeKnowledgeSkills', name: '', value: 2 }
		]);
		const select = el('selectskill', []);
		expect(run(el('knowledgeskilllevel', [select])).warnings).toEqual([
			'knowledgeskilllevel needs a choice'
		]);
		expect(kinds(run(el('knowledgeskilllevel', [select]), { forcedValue: 'Seattle' }))).toEqual([
			{ type: 'SkillLevel', name: 'Seattle', value: 1 }
		]);
		expect(kinds(run(el('knowledgeskillpoints', '3')))).toEqual([
			{ type: 'FreeKnowledgeSkills', name: '', value: 3 }
		]);
		expect(run(el('pushtext', 'x')).improvements).toEqual([]);
		expect(run(el('pushtextforqualitygroup', 'x', { group: 'SINner' })).warnings).toEqual([]);
	});
});

describe('rare handlers (rare.ts)', () => {
	it('penaltyfreesustain, actiondicepool and critter power levels', () => {
		expect(
			imps(el('penaltyfreesustain', [el('count', '(Rating - 1) / 2')]), { rating: 5 })
		).toEqual([
			{ type: 'PenaltyFreeSustain', name: '', value: Number.MAX_SAFE_INTEGER, rating: 2 }
		]);
		expect(imps(el('penaltyfreesustain', [el('force', '3')]))).toEqual([
			{ type: 'PenaltyFreeSustain', name: '', value: 3 }
		]);
		expect(imps(el('actiondicepool', [el('name', 'Snoop'), el('val', '-1')]))).toEqual([
			{ type: 'ActionDicePool', name: 'Snoop', value: -1 }
		]);
		expect(run(el('actiondicepool', [el('val', '1')])).warnings).toHaveLength(1);
		expect(
			imps(el('critterpowerlevels', [el('power', [el('name', 'Fear'), el('val', '2')])]))
		).toEqual([{ type: 'CritterPowerLevel', name: 'Fear', value: 2 }]);
		expect(imps(el('limitcritterpowercategory', 'Infected'))).toEqual([
			{ type: 'LimitCritterPowerCategory', name: 'Infected' }
		]);
	});

	it('critter powers and optional powers', () => {
		expect(
			imps(
				el('critterpowers', [
					el('power', 'Adaptive Coloration'),
					el('power', 'Allergy', { select: 'Sunlight, Mild', rating: '2' }),
					el('power', '')
				])
			)
		).toEqual([
			{ type: 'CritterPower', name: 'Adaptive Coloration', rating: 0 },
			{ type: 'CritterPower', name: 'Allergy', target: 'Sunlight, Mild', rating: 2 }
		]);
		const optional = el('optionalpowers', [
			el('optionalpower', 'Enhanced Senses', { select: 'Hearing' }),
			el('optionalpower', 'Enhanced Senses', { select: 'Smell' })
		]);
		expect(imps(optional, { forcedValue: 'Enhanced Senses (Smell)' })).toEqual([
			{ type: 'CritterPower', name: 'Enhanced Senses', target: 'Smell', rating: 0 }
		]);
		expect(run(optional).warnings).toHaveLength(1);
		expect(imps(el('optionalpowers', [el('optionalpower', 'Fear')], { count: '2' }))).toHaveLength(
			2
		);
	});

	it('addspirit and limitspiritcategory', () => {
		expect(imps(el('limitspiritcategory', [el('spirit', 'Spirit of Air')]))).toEqual([
			{ type: 'LimitSpiritCategory', name: 'Spirit of Air' }
		]);
		expect(imps(el('addspirit', ''), { forcedValue: 'Spirit of Man, Spirit of Fire' })).toEqual([
			{ type: 'AddSpirit', name: 'Spirit of Man' }
		]);
		const two = createImprovements(el('bonus', [el('addspirit', ''), el('addspirit', '')]), {
			source: 'Quality',
			sourceName: 'q',
			rating: 1,
			forcedValue: 'Spirit of Man, Spirit of Fire'
		});
		expect(two.improvements.map((i) => i.improvedName)).toEqual([
			'Spirit of Man',
			'Spirit of Fire'
		]);
		expect(two.selectedValue).toBe('Spirit of Man, Spirit of Fire');
		expect(run(el('addspirit', ''))).toMatchObject({ improvements: [] });
		expect(
			run(el('limitspiritcategory', [el('spirit', 'A'), el('spirit', 'B')]), { forcedValue: 'C' })
				.warnings
		).toHaveLength(1);
		expect(
			run(el('addspirit', [el('addtoselected', 'False')]), { forcedValue: 'Spirit of Man' })
				.selectedValue
		).toBe('');
	});
});
