// SPDX-License-Identifier: GPL-3.0-or-later
// What a player has to choose when adding an item whose bonus asks: the selections Chummer shows
// while it creates the item's improvements. The answer is kept as the item's extra and answers the
// select again whenever the bonus runs (see createImprovements).
import { childNode, childNodes, type RulesIndex, type XmlNodeJson } from '@chummer/data';
import type { Character } from './character.ts';
import { qiFocusPowers } from './adept-powers.ts';
import { bookActions } from './matrix-actions.ts';
import { optionalPowerLabel } from './handlers/rare.ts';

export type ItemPrompt =
	| { kind: 'choice'; label: string; options: string[] }
	| { kind: 'text'; label: string; suggestions: string[] };

const list = (s: string | undefined) =>
	(s ?? '')
		.split(',')
		.map((x) => x.trim())
		.filter(Boolean);

/** Port of AttributeSection.AttributeStrings. */
const ATTRIBUTES = [
	'BOD',
	'AGI',
	'REA',
	'STR',
	'CHA',
	'INT',
	'LOG',
	'WIL',
	'EDG',
	'MAG',
	'MAGAdept',
	'RES',
	'ESS',
	'DEP'
];

/**
 * Port of AddImprovementCollection.selectattribute: the listed attributes, or all but the excluded
 * ones, without ESS and the special attributes the character does not have.
 */
export function attributeOptions(node: XmlNodeJson, doc: Character): string[] {
	const listed = childNodes(node, 'attribute').map((a) => a.t ?? '');
	const excluded = new Set(childNodes(node, 'excludeattribute').map((a) => a.t ?? ''));
	let out = listed.length ? listed : ATTRIBUTES.filter((a) => !excluded.has(a));
	out = out.filter((a) => a !== 'ESS');
	if (!doc.magEnabled) out = out.filter((a) => a !== 'MAG' && a !== 'MAGAdept');
	// CHUMMER: MAGAdept needs a mystic adept with the MysAdeptSecondMAGAttribute option, off by default.
	else out = out.filter((a) => a !== 'MAGAdept');
	if (!doc.resEnabled) out = out.filter((a) => a !== 'RES');
	if (!doc.depEnabled) out = out.filter((a) => a !== 'DEP');
	return out;
}

/** A skill the character has, with its rating before cyberware (Skill.TotalBaseRating). */
export interface PromptSkill {
	name: string;
	totalBaseRating: number;
}

/**
 * Port of ImprovementManager.DoSelectSkill and SelectSkill.cs: BuildSkillList for active skills:
 * skills.xml filtered by the node's skillcategory (or skillcategories), excludecategory,
 * skillgroup, excludeskillgroup, limittoskill, excludeskill and limittoattribute. With
 * minimumrating or maximumrating, only skills whose TotalBaseRating is in range are offered, and
 * exotic skills only as the specific ones the character has.
 */
export function skillOptions(
	node: XmlNodeJson,
	rules: RulesIndex,
	skills: readonly PromptSkill[] = []
): string[] {
	const a = node.a ?? {};
	const listed = childNodes(childNode(node, 'skillcategories'), 'category').map((c) => c.t ?? '');
	const only = new Set(a.skillcategory ? list(a.skillcategory) : listed);
	const exclude = new Set(list(a.excludecategory));
	const group = new Set(list(a.skillgroup));
	const excludeGroup = new Set(list(a.excludeskillgroup));
	const names = new Set(list(a.select || a.limittoskill));
	const excludeNames = new Set(list(a.excludeskill));
	const attrs = new Set(list(a.limittoattribute));
	// CHUMMER: ValueToInt also evaluates expressions with the item's rating; the data only uses numbers.
	const min = Number(a.minimumrating) || 0;
	const max = a.maximumrating !== undefined ? Number(a.maximumrating) : Infinity;
	const limited = min > 0 || max < Infinity;
	const rating = new Map(skills.map((s) => [s.name, s.totalBaseRating]));
	const inRange = (name: string) => {
		const r = rating.get(name);
		return r === undefined ? min <= 0 : r >= min && r <= max;
	};
	const allowed = (n: XmlNodeJson, name: string) => {
		const category = childNode(n, 'category')?.t ?? '';
		const skillGroup = childNode(n, 'skillgroup')?.t ?? '';
		if (only.size && !only.has(category)) return false;
		if (exclude.has(category)) return false;
		if (group.size && !group.has(skillGroup)) return false;
		if (excludeGroup.has(skillGroup)) return false;
		if (names.size && !names.has(name)) return false;
		if (excludeNames.has(name)) return false;
		if (attrs.size && !attrs.has(childNode(n, 'attribute')?.t ?? '')) return false;
		return true;
	};
	const records = rules.bundle.files['skills.xml']?.skills ?? [];
	const out: string[] = [];
	for (const r of records) {
		const n = r.node;
		if (childNode(n, 'hide')) continue;
		const exotic = childNode(n, 'exotic')?.t === 'True';
		if (exotic && min > 0) continue;
		if (!allowed(n, r.name)) continue;
		if (limited && !inRange(r.name)) continue;
		out.push(r.name);
	}
	// Add in any exotic skills the character has if we need a minimum rating.
	if (min > 0)
		for (const s of skills) {
			const at = s.name.indexOf(' (');
			if (at === -1) continue;
			const base = records.find(
				(r) => r.name === s.name.slice(0, at) && childNode(r.node, 'exotic')?.t === 'True'
			);
			// SelectSkill checks an exotic skill's base name (Skill.Name) against the name filters.
			if (!base || !inRange(s.name) || out.includes(s.name) || !allowed(base.node, base.name))
				continue;
			out.push(s.name);
		}
	return out.sort((x, y) => x.localeCompare(y));
}

/** The names in one list of a data file, those of the categories `test` lets through. */
const names = (
	rules: RulesIndex,
	file: string,
	list: string,
	test: (category: string) => boolean = () => true
) =>
	(rules.bundle.files[file]?.[list] ?? [])
		.filter((r) => !childNode(r.node, 'hide') && test(childNode(r.node, 'category')?.t ?? ''))
		.map((r) => r.name)
		.filter((n, i, all) => n && all.indexOf(n) === i)
		.sort((a, b) => a.localeCompare(b));

const skillGroups = (rules: RulesIndex) =>
	(rules.bundle.files['skills.xml']?.skills ?? [])
		.map((r) => childNode(r.node, 'skillgroup')?.t?.trim() ?? '')
		.filter((n, i, all) => n && all.indexOf(n) === i)
		.sort((a, b) => a.localeCompare(b));

/** Spirits in traditions.xml and, for addspirit, critters of category Spirits. */
function allSpirits(rules: RulesIndex, critters: boolean): string[] {
	const names = new Set<string>();
	for (const r of rules.bundle.files['traditions.xml']?.spirits ?? []) names.add(r.name);
	if (critters)
		for (const r of rules.bundle.files['critters.xml']?.metatypes ?? [])
			if (childNode(r.node, 'category')?.t === 'Spirits') names.add(r.name);
	return [...names].sort((a, b) => a.localeCompare(b));
}

/** Port of Weapon.cs: RangeType, from the weapon's data <type>. */
function weaponRangeType(w: Character['weapons'][number], rules: RulesIndex): string {
	return childNode(rules.find('weapon', w.sourceId ?? '', w.name)?.node, 'type')?.t ?? 'Ranged';
}

/**
 * The choice an item's bonus asks for when it is added, if any. Only the first select of the bonus
 * is asked: an item keeps one extra.
 */
export function itemPrompt(
	node: XmlNodeJson | undefined,
	doc: Character,
	rules: RulesIndex,
	opts: {
		parentSide?: string;
		sides?: readonly string[];
		/** The character's active skills, for minimumrating and maximumrating. */
		skills?: readonly PromptSkill[];
	} = {}
): ItemPrompt | undefined {
	for (const block of ['bonus', 'firstlevelbonus']) {
		for (const c of childNode(node, block)?.c ?? []) {
			switch (c.n) {
				case 'selecttext':
					return { kind: 'text', label: 'Text', suggestions: [] };
				case 'selectattribute':
					return { kind: 'choice', label: 'Attribute', options: attributeOptions(c, doc) };
				case 'selectattributes': {
					// Exceptional Attribute and the like: one <selectattribute>. Several are left to
					// the extra as a list (the handler takes them in order).
					const each = childNodes(c, 'selectattribute');
					if (each.length === 1)
						return { kind: 'choice', label: 'Attribute', options: attributeOptions(each[0]!, doc) };
					break;
				}
				case 'actiondicepool': {
					// Port of AddImprovementCollection.actiondicepool: the actions of the category.
					if (childNode(c, 'name')) break;
					const options = bookActions(rules, c.a?.category)
						.map((r) => r.name)
						.sort((a, b) => a.localeCompare(b));
					if (options.length) return { kind: 'choice', label: 'Action', options };
					break;
				}
				case 'blackmarketdiscount': {
					// Port of AddImprovementCollection.blackmarketdiscount: the categories in
					// options.xml blackmarketpipelinecategories.
					const options = (rules.bundle.files['options.xml']?.blackmarketpipelinecategories ?? [])
						.map((r) => r.name)
						.filter(Boolean);
					if (options.length) return { kind: 'choice', label: 'Black market category', options };
					break;
				}
				case 'selectquality': {
					// CHUMMER: the list is not filtered by each quality's requirements, and
					// <discountqualities> is not offered.
					const options = childNodes(c, 'quality').flatMap((q) => (q.t ? [q.t.trim()] : []));
					return { kind: 'choice', label: 'Quality', options };
				}
				case 'addspirit':
				case 'limitspiritcategory': {
					// Port of AddImprovementCollection.AddSpiritOrSprite: the listed spirits, or every
					// spirit in traditions.xml and every critter of category Spirits.
					const listed = childNodes(c, 'spirit').flatMap((x) => (x.t ? [x.t.trim()] : []));
					if (listed.length === 1) break;
					const options = listed.length ? listed : allSpirits(rules, c.n === 'addspirit');
					return { kind: 'choice', label: 'Spirit', options };
				}
				case 'optionalpowers': {
					const options = childNodes(c, 'optionalpower').flatMap((x) =>
						x.t ? [optionalPowerLabel(x.t.trim(), x.a?.select)] : []
					);
					if (options.length > 1) return { kind: 'choice', label: 'Power', options };
					break;
				}
				case 'weaponspecificdice': {
					// Port of CreateWeaponSpecificImprovement: the character's weapons of the type.
					const type = c.a?.type;
					const options = weaponLabels(doc.weapons)
						.filter(({ weapon }) => !type || weaponRangeType(weapon, rules) === type)
						.map((w) => w.label);
					return { kind: 'choice', label: 'Weapon', options };
				}
				case 'skillgroupdisablechoice': {
					// Port of AddImprovementCollection.skillgroupdisablechoice.
					const listed = childNodes(c, 'skillgroup').flatMap((g) => (g.t ? [g.t.trim()] : []));
					const options = listed.length ? listed : skillGroups(rules);
					return { kind: 'choice', label: 'Skill group', options };
				}
				case 'dealerconnection': {
					// Port of AddImprovementCollection.dealerconnection: the kinds not picked before.
					const taken = new Set(
						doc.qualities.filter((q) => q.name === childNode(node, 'name')?.t).map((q) => q.extra)
					);
					const options = childNodes(c, 'category').flatMap((x) => (x.t ? [x.t.trim()] : []));
					return {
						kind: 'choice',
						label: 'Kind of vehicle',
						options: options.filter((x) => !taken.has(x))
					};
				}
				case 'selectcontact':
					// CHUMMER: Chummer lists the contacts, and Sensei then asks what is taught. An item keeps
					// one text here, so both go in it.
					return {
						kind: 'text',
						label: childNode(childNode(node, block), 'selecttext')
							? 'Contact and what they teach'
							: 'Contact',
						suggestions: doc.contacts.map((x) => x.name).filter(Boolean)
					};
				case 'selectpowers':
					// Port of AddImprovementCollection.selectpowers, which only asks an adept.
					if (!doc.adept) break;
					return {
						kind: 'choice',
						label: 'Power',
						options: qiFocusPowers(doc, rules, opts.skills ?? [])
					};
				case 'selectspell': {
					// Port of AddImprovementCollection.selectspell with SelectSpell.cs, by category.
					// CHUMMER: the spells the character could not learn are listed too, as for an Innate Spell.
					const category = c.a?.category;
					return {
						kind: 'choice',
						label: 'Spell',
						options: names(rules, 'spells.xml', 'spells', (n) => !category || n === category)
					};
				}
				case 'selectinherentaiprogram':
					return {
						kind: 'choice',
						label: 'Program',
						options: names(rules, 'programs.xml', 'programs')
					};
				case 'selectsprite':
					return {
						kind: 'choice',
						label: 'Sprite',
						options: names(rules, 'critters.xml', 'metatypes', (n) => n.includes('Sprites'))
					};
				case 'selectcyberware': {
					const category = childNode(c, 'category')?.t?.trim();
					return {
						kind: 'choice',
						label: 'Cyberware',
						options: names(rules, 'cyberware.xml', 'cyberwares', (n) => !category || n === category)
					};
				}
				case 'selectexpertise': {
					// Port of AddImprovementCollection.selectexpertise: the specializations of the skill.
					const skill = rules.find('skill', '', c.a?.limittoskill ?? '')?.node;
					const options = childNodes(childNode(skill, 'specs'), 'spec').flatMap((x) =>
						x.t ? [x.t.trim()] : []
					);
					return { kind: 'choice', label: 'Expertise', options };
				}
				case 'selectlimit': {
					const listed = childNodes(c, 'limit').flatMap((x) => (x.t ? [x.t.trim()] : []));
					return {
						kind: 'choice',
						label: 'Limit',
						options: listed.length ? listed : ['Physical', 'Mental', 'Social']
					};
				}
				case 'selectside':
					return { kind: 'choice', label: 'Side of the body', options: ['Left', 'Right'] };
				case 'activesoft':
					return { kind: 'choice', label: 'Skill', options: skillOptions(c, rules) };
				case 'skillsoft':
					return {
						kind: 'text',
						label: c.a?.skillcategory === 'Language' ? 'Language' : 'Knowledge skill',
						suggestions: doc.knowledgeSkills
							.filter((k) => (k.type === 'Language') === (c.a?.skillcategory === 'Language'))
							.map((k) => k.name)
					};
				case 'selectskill': {
					const knowledge = c.a?.knowledgeskills === 'True' || c.a?.knowledgeskill === 'True';
					if (knowledge)
						return {
							kind: 'text',
							label: 'Knowledge skill',
							suggestions: doc.knowledgeSkills.map((k) => k.name)
						};
					return { kind: 'choice', label: 'Skill', options: skillOptions(c, rules, opts.skills) };
				}
			}
		}
	}
	// Limbs and paired ware go on one side; parts inherit their parent's side.
	// Port of Cyberware.cs: Create (selectside) with SelectSide.cs. `sides` are those whose
	// requirements are met (allowedSides); one left is taken without asking. CHUMMER: Chummer also
	// forces the side that has a free modular mount; mount blocking is not ported.
	if (childNode(node, 'selectside') && !opts.parentSide)
		return { kind: 'choice', label: 'Side', options: [...(opts.sides ?? ['Left', 'Right'])] };
	return undefined;
}

/** The character's weapons by name, numbered from the second of a name on: "Katana (2)". */
export const weaponLabels = <T extends { name: string }>(weapons: readonly T[]) =>
	weapons.map((weapon, i) => {
		const n = weapons.slice(0, i).filter((w) => w.name === weapon.name).length + 1;
		return { weapon, label: n > 1 ? `${weapon.name} (${n})` : weapon.name };
	});

/**
 * Check the answer to an item's prompt. Returns the extra to store, or a message. A list with one
 * option needs no answer.
 */
export function answerPrompt(
	prompt: ItemPrompt | undefined,
	name: string,
	extra: string | undefined
): { extra?: string } | string {
	const value = extra?.trim() ?? '';
	if (!prompt) return { extra: value || undefined };
	if (prompt.kind === 'text')
		return value ? { extra: value } : `${name} needs a ${prompt.label.toLowerCase()}.`;
	if (prompt.options.length === 1 && !value) return { extra: prompt.options[0] };
	if (!prompt.options.includes(value))
		return prompt.options.length
			? `Choose ${/^[aeiou]/i.test(prompt.label) ? 'an' : 'a'} ${prompt.label.toLowerCase()} for ${name}.`
			: `${name} has no ${prompt.label.toLowerCase()} to choose here.`;
	return { extra: value };
}
