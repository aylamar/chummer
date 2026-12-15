// SPDX-License-Identifier: GPL-3.0-or-later
// Link imported items to the ruleset: by sourceid, then by name. Items with no record are kept
// with a snapshot of their saved XML and listed in the import report; nothing is dropped.
import { RulesIndex, type ItemKind, type XmlNodeJson } from '@chummer/data';
export { ITEM_SOURCES, RulesIndex, type ItemKind } from '@chummer/data';
import type { CharacterInput, Cyberware, Gear, Weapon } from '@chummer/engine';

export interface UnmatchedItem {
	kind: ItemKind;
	name: string;
	id?: string;
	sourceId: string;
	/** The book the item came from, when the ruleset does not have it enabled or at all. */
	source?: string;
}

export interface LinkResult {
	matchedById: number;
	matchedByName: number;
	unmatched: UnmatchedItem[];
}

interface Linkable {
	id?: string;
	sourceId?: string;
	name: string;
	source?: string;
	snapshot?: unknown;
}

/**
 * Match every item of a mapped character to the ruleset, filling in sourceId from the record when
 * the item matched by name. `origin` gives each item's saved XML, kept as a snapshot when unmatched.
 */
export function linkCharacter(
	doc: CharacterInput,
	rules: RulesIndex,
	origin: (id: string) => XmlNodeJson | undefined
): LinkResult {
	const result: LinkResult = { matchedById: 0, matchedByName: 0, unmatched: [] };
	const link = (kind: ItemKind, it: Linkable | undefined) => {
		if (!it) return;
		const sourceId = it.sourceId ?? '';
		const byId = sourceId ? rules.find(kind, sourceId, '') : undefined;
		if (byId) {
			result.matchedById++;
			return;
		}
		const byName = rules.find(kind, '', it.name);
		if (byName) {
			result.matchedByName++;
			if (byName.id) it.sourceId = byName.id.toLowerCase();
			return;
		}
		const node = it.id ? origin(it.id) : undefined;
		if (node) it.snapshot = node;
		result.unmatched.push({
			kind,
			name: it.name,
			id: it.id,
			sourceId,
			source: it.source
		});
	};
	const each = <T extends Linkable>(kind: ItemKind, items: readonly T[] | undefined) => {
		for (const it of items ?? []) link(kind, it);
	};

	// Metatype: no instance id.
	link('metatype', doc.metatype);
	for (const s of doc.skills ?? []) {
		// Exotic skills are saved as "Name (Specific)"; the record is "Name".
		const record = rules.find('skill', s.sourceId ?? '', s.name.replace(/ \(.*\)$/, ''));
		if (record) {
			if (s.sourceId) result.matchedById++;
			else {
				result.matchedByName++;
				s.sourceId = record.id.toLowerCase();
			}
		} else result.unmatched.push({ kind: 'skill', name: s.name, sourceId: s.sourceId ?? '' });
	}
	// Knowledge skills are free text; only the ones with an id are checked.
	for (const k of doc.knowledgeSkills ?? []) if (k.sourceId) link('knowledgeSkill', k);
	each('quality', doc.qualities);
	each('spell', doc.spells);
	each('power', doc.powers);
	each('enhancement', doc.enhancements);
	each('complexForm', doc.complexForms);
	each('aiProgram', doc.aiPrograms);
	each('critterPower', doc.critterPowers);
	for (const m of doc.martialArts ?? []) {
		link('martialArt', m);
		each('technique', m.techniques);
	}
	for (const m of doc.metamagics ?? []) link(m.kind === 'Echo' ? 'echo' : 'metamagic', m);
	each('art', doc.arts);
	each('mentorSpirit', doc.mentorSpirits);
	if (doc.tradition) link('tradition', doc.tradition);

	type GearIn = Gear;
	const gearTree = (items: readonly GearIn[] | undefined) => {
		for (const g of items ?? []) {
			link('gear', g);
			gearTree(g.children);
		}
	};
	type WeaponIn = Weapon;
	const weaponTree = (items: readonly WeaponIn[] | undefined) => {
		for (const w of items ?? []) {
			link('weapon', w);
			for (const a of w.accessories ?? []) {
				link('accessory', a);
				gearTree(a.gear);
			}
			weaponTree(w.underbarrel);
		}
	};
	type WareIn = Cyberware;
	const wareTree = (items: readonly WareIn[] | undefined) => {
		for (const c of items ?? []) {
			link(c.kind === 'Bioware' ? 'bioware' : 'cyberware', c);
			wareTree(c.children);
			gearTree(c.gear);
		}
	};
	for (const a of doc.armor ?? []) {
		link('armor', a);
		for (const m of a.mods ?? []) {
			link('armorMod', m);
			gearTree(m.gear as Gear[] | undefined);
		}
		gearTree(a.gear as Gear[] | undefined);
	}
	weaponTree(doc.weapons as Weapon[] | undefined);
	wareTree(doc.cyberware as Cyberware[] | undefined);
	gearTree(doc.gear as Gear[] | undefined);
	for (const v of doc.vehicles ?? []) {
		link('vehicle', v);
		for (const m of v.mods ?? []) {
			link('vehicleMod', m);
			weaponTree(m.weapons as Weapon[] | undefined);
			wareTree(m.cyberware as Cyberware[] | undefined);
		}
		for (const w of v.weaponMounts ?? []) {
			link('weaponMount', w);
			weaponTree(w.weapons as Weapon[] | undefined);
			for (const m of w.mods ?? []) link('vehicleMod', m);
		}
		weaponTree(v.weapons as Weapon[] | undefined);
		gearTree(v.gear as Gear[] | undefined);
	}
	for (const l of doc.lifestyles ?? []) {
		// Advanced lifestyles are named by the user; their base lifestyle is the record.
		const base = rules.find('lifestyle', l.sourceId ?? '', l.baseLifestyle || l.name);
		if (base) {
			if (l.sourceId) result.matchedById++;
			else {
				result.matchedByName++;
				if (base.id) l.sourceId = base.id.toLowerCase();
			}
		} else link('lifestyle', l);
		each('lifestyleQuality', l.qualities);
	}
	for (const d of doc.drugs ?? []) {
		// Custom drugs are built from components; only the components are records.
		each('drugComponent', d.components);
	}
	return result;
}
