// SPDX-License-Identifier: GPL-3.0-or-later
// What the requirement checks read from a character document, and the check an item gets when the
// player picks it. Chummer reads these straight from its Character object; see
// Chummer/Backend/Static/SelectionShared.cs: RequirementsMetCoreAsync.
import { textOf, type RulesIndex, type XmlNodeJson } from '@chummer/data';
import type { Character, Cyberware, Gear, Weapon } from './character.ts';
import { collectImprovements } from './collect.ts';
import { valueOf, type Improvement } from './improvement.ts';
import {
	requirementsMet,
	type RequirementParent,
	type RequirementView,
	type WareItem
} from './requirements.ts';
import { buildSheet, type Sheet } from './sheet.ts';
import { balances } from './career.ts';

const named = (i: { name: string; sourceId?: string; rating?: number; extra?: string }) => ({
	name: i.name,
	sourceId: i.sourceId,
	rating: i.rating,
	extra: i.extra
});

function wareItem(w: Cyberware, rules: RulesIndex): WareItem {
	const node = rules.find(w.kind === 'Bioware' ? 'bioware' : 'cyberware', w.sourceId, w.name)?.node;
	return {
		...named(w),
		kind: w.kind,
		category: w.category ?? '',
		plugsIntoModularMount: textOf(node, 'plugsintomodularmount') ?? '',
		location: w.location ?? '',
		grade: w.grade,
		children: w.children.map((c) => wareItem(c, rules))
	};
}

const allWeapons = (list: readonly Weapon[]): Weapon[] =>
	list.flatMap((w) => [w, ...allWeapons(w.underbarrel)]);
const allGear = (list: readonly Gear[]): Gear[] => list.flatMap((g) => [g, ...allGear(g.children)]);

/**
 * Port of Character.cs: LimbCount. With no slot, the setting's limb count; with one, 1 (2 for arms
 * and legs) plus AddLimb improvements for that slot.
 */
export function limbCount(
	improvements: readonly Improvement[],
	slot: string,
	settingLimbCount = 6
): number {
	if (!slot) return settingLimbCount + Math.round(valueOf(improvements, 'AddLimb').value);
	const added = valueOf(improvements, 'AddLimb', { improvedName: slot }).value;
	return 1 + Math.round(added) + (slot === 'arm' || slot === 'leg' ? 1 : 0);
}

/**
 * The character's qualities, plus the quality its priority talent grants. Chummer adds that quality
 * (priorities.xml <talent><qualities>) to the character; this port keeps only the talent choice.
 */
function withTalentQuality(doc: Character) {
	const list = doc.qualities.map(named);
	const talent = doc.priorities?.talent;
	if (talent && !list.some((q) => q.name === talent)) list.push(named({ name: talent }));
	return list;
}

/** The requirement view of a character, from its document and the engine's results. */
export function requirementView(
	doc: Character,
	rules: RulesIndex,
	ctx: { improvements?: readonly Improvement[]; sheet?: Sheet } = {}
): RequirementView {
	const improvements = ctx.improvements ?? collectImprovements(doc, rules).improvements;
	const sheet = ctx.sheet ?? buildSheet(doc, { rules, improvements });
	const attrs = new Map(
		[...sheet.attributes, ...sheet.specialAttributes].map((a) => [
			a.abbrev,
			{ value: a.value, totalValue: a.totalValue }
		])
	);
	const skillView = (s: Sheet['skills'][number]) => ({
		name: s.name,
		rating: s.rating,
		totalBaseRating: s.totalBaseRating,
		specializations: s.specializations.map((p) => p.name)
	});
	const traditionNode = doc.tradition
		? rules.find('tradition', doc.tradition.sourceId, doc.tradition.name)?.node
		: undefined;
	return {
		created: doc.created,
		usesPriorityTables: doc.buildMethod === 'Priority' || doc.buildMethod === 'SumtoTen',
		improvements,
		attribute: (a) => attrs.get(a),
		careerKarma: balances(doc).karmaEarned,
		nuyen: sheet.nuyen,
		essence: sheet.essence,
		initiateGrade: doc.initiationGrades.filter((g) => !g.technomancer).length,
		submersionGrade: doc.initiationGrades.filter((g) => g.technomancer).length,
		streetCred: sheet.streetCred,
		notoriety: sheet.notoriety,
		magEnabled: doc.magEnabled,
		resEnabled: doc.resEnabled,
		depEnabled: doc.depEnabled,
		critterEnabled: doc.critter,
		metatype: doc.metatype.name,
		metatypeId: doc.metatype.sourceId,
		metatypeCategory: doc.metatype.category,
		metavariant: doc.metatype.metavariant?.name,
		metavariantId: doc.metatype.metavariant?.sourceId,
		limbCount: (slot) => limbCount(improvements, slot),
		qualities: withTalentQuality(doc),
		lifestyles: doc.lifestyles.map((l) => ({
			baseLifestyle: l.baseLifestyle,
			qualities: l.qualities.map(named)
		})),
		metamagics: doc.metamagics.map((m) => ({
			...named(m),
			source: m.kind === 'Echo' ? 'Echo' : 'Metamagic'
		})),
		arts: doc.arts.map(named),
		enhancements: doc.enhancements.map(named),
		powers: doc.powers.map(named),
		critterPowers: doc.critterPowers.map(named),
		martialArts: doc.martialArts.map((m) => ({
			...named(m),
			techniques: m.techniques.map(named)
		})),
		spells: doc.spells.map((s) => {
			const node = rules.find('spell', s.sourceId, s.name)?.node;
			return {
				...named(s),
				category: s.category ?? textOf(node, 'category') ?? '',
				descriptors: (textOf(node, 'descriptor') ?? '').split(',').map((d) => d.trim())
			};
		}),
		aiPrograms: doc.aiPrograms.map(named),
		weapons: [
			...allWeapons(doc.weapons),
			...doc.vehicles.flatMap((v) =>
				allWeapons([
					...v.weapons,
					...v.weaponMounts.flatMap((m) => m.weapons),
					...v.mods.flatMap((m) => m.weapons)
				])
			)
		].map((w) => ({
			...named(w),
			specialModifications: w.accessories.filter(
				(a) =>
					textOf(rules.find('accessory', a.sourceId, a.name)?.node, 'specialmodification') ===
					'True'
			).length
		})),
		specialModificationLimit: valueOf(improvements, 'SpecialModificationLimit').value,
		gear: allGear(doc.gear).map(named),
		armor: doc.armor.map((a) => ({ ...named(a), mods: a.mods.map(named) })),
		vehicles: doc.vehicles.map((v) => ({ ...named(v), mods: v.mods.map(named) })),
		cyberware: doc.cyberware.map((w) => wareItem(w, rules)),
		skills: sheet.skills.map(skillView),
		knowledgeSkills: sheet.knowledgeSkills.map(skillView),
		skillGroups: sheet.skillGroups,
		tradition: doc.tradition
			? {
					name: doc.tradition.name,
					sourceId: doc.tradition.sourceId,
					spiritForm: textOf(traditionNode, 'spiritform')
				}
			: undefined,
		powerNameById: (id) => rules.find('power', id, '')?.name
	};
}

/** The item a new child item goes into, as the requirement checks see it. */
export function requirementParent(
	doc: Character,
	rules: RulesIndex,
	kind: string,
	parentId: string | undefined
): RequirementParent | undefined {
	if (!parentId) return undefined;
	switch (kind) {
		case 'cyberware':
		case 'bioware': {
			const find = (list: readonly Cyberware[]): Cyberware | undefined => {
				for (const w of list) {
					if (w.id === parentId) return w;
					const hit = find(w.children);
					if (hit) return hit;
				}
				return undefined;
			};
			const w = find(doc.cyberware);
			return w && { kind: 'cyberware', children: w.children.map((c) => wareItem(c, rules)) };
		}
		case 'accessory': {
			const w = allWeapons(doc.weapons).find((x) => x.id === parentId);
			return w && { kind: 'weapon', accessories: w.accessories.map(named) };
		}
		case 'armorMod': {
			const a = doc.armor.find((x) => x.id === parentId);
			return a && { kind: 'armor', mods: a.mods.map(named) };
		}
		case 'technique': {
			const m = doc.martialArts.find((x) => x.id === parentId);
			return m && { kind: 'martialart', techniques: m.techniques.map(named) };
		}
		case 'lifestyleQuality': {
			const l = doc.lifestyles.find((x) => x.id === parentId);
			return (
				l && {
					kind: 'lifestyle',
					baseLifestyle: l.baseLifestyle,
					qualities: l.qualities.map(named)
				}
			);
		}
		case 'vehicleMod': {
			const v = doc.vehicles.find((x) => x.id === parentId);
			return v && { kind: 'vehicle', mods: v.mods.map(named) };
		}
		case 'gear': {
			const g = allGear(doc.gear).find((x) => x.id === parentId);
			return g && { kind: 'gear', children: g.children.map(named) };
		}
		default:
			return undefined;
	}
}

/** The sides a limb or paired ware can go on: those where its requirements and limit are met. */
export function allowedSides(
	node: XmlNodeJson,
	view: RequirementView,
	parent?: RequirementParent
): string[] {
	return ['Left', 'Right'].filter(
		(location) => requirementsMet(node, view, { parent, location }).met
	);
}
