// SPDX-License-Identifier: GPL-3.0-or-later
// What a player has to choose when adding an item whose bonus asks: the selections Chummer shows
// while it creates the item's improvements. The answer is kept as the item's extra and answers the
// select again whenever the bonus runs (see createImprovements).
import { childNode, childNodes, type RulesIndex, type XmlNodeJson } from '@chummer/data';
import type { Character } from './character.ts';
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

/**
 * Port of ImprovementManager.DoSelectSkill for active skills: skills.xml filtered by the node's
 * skillcategory, excludecategory, skillgroup, excludeskillgroup, limittoskill and limittoattribute.
 */
export function skillOptions(node: XmlNodeJson, rules: RulesIndex): string[] {
	const a = node.a ?? {};
	const only = new Set(list(a.skillcategory));
	const exclude = new Set(list(a.excludecategory));
	const group = new Set(list(a.skillgroup));
	const excludeGroup = new Set(list(a.excludeskillgroup));
	const names = new Set(list(a.select || a.limittoskill));
	const attrs = new Set(list(a.limittoattribute));
	const out: string[] = [];
	for (const r of rules.bundle.files['skills.xml']?.skills ?? []) {
		const n = r.node;
		if (childNode(n, 'hide')) continue;
		const category = childNode(n, 'category')?.t ?? '';
		const skillGroup = childNode(n, 'skillgroup')?.t ?? '';
		if (only.size && !only.has(category)) continue;
		if (exclude.has(category)) continue;
		if (group.size && !group.has(skillGroup)) continue;
		if (excludeGroup.has(skillGroup)) continue;
		if (names.size && !names.has(r.name)) continue;
		if (attrs.size && !attrs.has(childNode(n, 'attribute')?.t ?? '')) continue;
		out.push(r.name);
	}
	return out.sort((x, y) => x.localeCompare(y));
}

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
	opts: { parentSide?: string; sides?: readonly string[] } = {}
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
					const options = doc.weapons
						.filter((w) => !type || weaponRangeType(w, rules) === type)
						.map((w) => w.name)
						.filter((n, i, all) => all.indexOf(n) === i);
					return { kind: 'choice', label: 'Weapon', options };
				}
				case 'selectskill': {
					const knowledge = c.a?.knowledgeskills === 'True' || c.a?.knowledgeskill === 'True';
					if (knowledge)
						return {
							kind: 'text',
							label: 'Knowledge skill',
							suggestions: doc.knowledgeSkills.map((k) => k.name)
						};
					return { kind: 'choice', label: 'Skill', options: skillOptions(c, rules) };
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
			? `Choose a ${prompt.label.toLowerCase()} for ${name}.`
			: `${name} has no ${prompt.label.toLowerCase()} to choose here.`;
	return { extra: value };
}
