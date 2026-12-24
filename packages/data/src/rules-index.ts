// SPDX-License-Identifier: GPL-3.0-or-later
// Fast lookups of rules records by kind of item: by sourceid, then by name.
import type { DataRecord, RulesBundle } from './compile.ts';

/** Where each kind of item lives in the data: file and sections, tried in order. */
export const ITEM_SOURCES = {
	quality: [['qualities.xml', 'qualities']],
	spell: [['spells.xml', 'spells']],
	power: [['powers.xml', 'powers']],
	enhancement: [['powers.xml', 'enhancements']],
	complexForm: [['complexforms.xml', 'complexforms']],
	aiProgram: [['programs.xml', 'programs']],
	critterPower: [['critterpowers.xml', 'powers']],
	martialArt: [['martialarts.xml', 'martialarts']],
	technique: [['martialarts.xml', 'techniques']],
	metamagic: [['metamagic.xml', 'metamagics']],
	echo: [['echoes.xml', 'echoes']],
	art: [['metamagic.xml', 'arts']],
	mentorSpirit: [
		['mentors.xml', 'mentors'],
		['paragons.xml', 'mentors']
	],
	tradition: [
		['traditions.xml', 'traditions'],
		['streams.xml', 'traditions']
	],
	armor: [['armor.xml', 'armors']],
	armorMod: [['armor.xml', 'mods']],
	weapon: [['weapons.xml', 'weapons']],
	accessory: [['weapons.xml', 'accessories']],
	cyberware: [['cyberware.xml', 'cyberwares']],
	bioware: [['bioware.xml', 'biowares']],
	gear: [['gear.xml', 'gears']],
	vehicle: [['vehicles.xml', 'vehicles']],
	vehicleMod: [
		['vehicles.xml', 'mods'],
		['vehicles.xml', 'weaponmountmods']
	],
	weaponMount: [['vehicles.xml', 'weaponmounts']],
	lifestyle: [['lifestyles.xml', 'lifestyles']],
	lifestyleQuality: [['lifestyles.xml', 'qualities']],
	drug: [['drugs.xml', 'drugs']],
	drugComponent: [['drugcomponents.xml', 'drugcomponents']],
	skill: [['skills.xml', 'skills']],
	knowledgeSkill: [['skills.xml', 'knowledgeskills']],
	cyberwareGrade: [['cyberware.xml', 'grades']],
	biowareGrade: [['bioware.xml', 'grades']],
	spirit: [
		['critters.xml', 'metatypes'],
		['traditions.xml', 'spirits']
	],
	metatype: [
		['metatypes.xml', 'metatypes'],
		['critters.xml', 'metatypes'],
		['vessels.xml', 'metatypes']
	]
} as const satisfies Record<string, readonly (readonly [string, string])[]>;

export type ItemKind = keyof typeof ITEM_SOURCES;

/** Fast lookups over a rules bundle. */
export class RulesIndex {
	private readonly byId = new Map<string, DataRecord>();
	private readonly byName = new Map<string, DataRecord>();
	constructor(readonly bundle: RulesBundle) {
		for (const [file, sections] of Object.entries(bundle.files))
			for (const [section, records] of Object.entries(sections))
				for (const r of records) {
					if (r.id) this.byId.set(`${file}|${section}|${r.id.toLowerCase()}`, r);
					const key = `${file}|${section}|${r.name}`;
					if (r.name && !this.byName.has(key)) this.byName.set(key, r);
				}
	}
	find(kind: ItemKind, sourceId: string, name: string): DataRecord | undefined {
		return this.place(kind, sourceId, name)?.record;
	}
	/** The record `find` gives, and the file it is in. */
	place(
		kind: ItemKind,
		sourceId: string,
		name: string
	): { file: string; record: DataRecord } | undefined {
		const places = ITEM_SOURCES[kind];
		if (sourceId)
			for (const [file, section] of places) {
				const record = this.byId.get(`${file}|${section}|${sourceId.toLowerCase()}`);
				if (record) return { file, record };
			}
		for (const [file, section] of places) {
			const record = this.byName.get(`${file}|${section}|${name}`);
			if (record) return { file, record };
		}
		return undefined;
	}
	/** A record of a file by id, or else by name, in any section. */
	record(file: string, nameOrId: string): DataRecord | undefined {
		const sections = this.bundle.files[file];
		if (!sections) return undefined;
		for (const section of Object.keys(sections)) {
			const r = this.byId.get(`${file}|${section}|${nameOrId.toLowerCase()}`);
			if (r) return r;
		}
		for (const section of Object.keys(sections)) {
			const r = this.byName.get(`${file}|${section}|${nameOrId}`);
			if (r) return r;
		}
		return undefined;
	}
	/** Name of a record by id in any section of a file. */
	nameById(file: string, id: string): string | undefined {
		const sections = this.bundle.files[file];
		if (!sections) return undefined;
		for (const section of Object.keys(sections)) {
			const r = this.byId.get(`${file}|${section}|${id.toLowerCase()}`);
			if (r) return r.name;
		}
		return undefined;
	}
}
