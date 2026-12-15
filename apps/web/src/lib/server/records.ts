// SPDX-License-Identifier: GPL-3.0-or-later
// Rules records for the pickers: a short summary of each record of one kind, searchable.
import { ITEM_SOURCES, textOf, type ItemKind, type RulesIndex } from '@chummer/data';
import {
	itemPrompt,
	lifeModuleChoices,
	lifeModuleNode,
	lifeModulePrompts,
	mentorPrompts,
	type Character,
	type ItemPrompt
} from '@chummer/engine';

export interface RecordSummary {
	id: string;
	name: string;
	category: string;
	source: string;
	page: string;
	/** Karma for qualities, points for powers, nuyen for gear, as the data writes it. */
	cost?: string;
	karma?: string;
	avail?: string;
	rating?: string;
	/** Life modules and mentor spirits: what the player chooses when adding it. */
	prompts?: { label: string; options: string[] }[];
	/** What the item's bonus asks for when it is added (needs the character). */
	prompt?: ItemPrompt;
}

export const PICKER_KINDS = [
	'quality',
	'spell',
	'power',
	'complexForm',
	'gear',
	'weapon',
	'armor',
	'cyberware',
	'bioware',
	'vehicle',
	'accessory',
	'armorMod',
	'vehicleMod',
	'lifestyle',
	'martialArt',
	'mentorSpirit',
	'skill',
	'metatype',
	'tradition',
	'lifeModule'
] as const satisfies readonly (ItemKind | 'lifeModule')[];
export type PickerKind = (typeof PICKER_KINDS)[number];

/** Records of a kind, filtered by a search string and the ruleset's books. */
export function listRecords(
	rules: RulesIndex,
	kind: PickerKind,
	opts: {
		q?: string;
		category?: string;
		limit?: number;
		/** The character, for the choices it can take (mentor bonuses, attributes, skills). */
		doc?: Character;
	} = {}
): RecordSummary[] {
	const q = opts.q?.trim().toLowerCase() ?? '';
	const books = new Set(rules.bundle.enabledBooks);
	if (kind === 'lifeModule')
		return lifeModuleChoices(rules, opts.category || undefined)
			.filter((c) => !q || `${c.module ?? ''} ${c.name}`.toLowerCase().includes(q))
			.map((c) => ({
				id: c.id,
				name: c.name,
				category: c.module ?? c.stage,
				source: c.source,
				page: c.page,
				karma: String(c.karma),
				prompts: lifeModulePrompts(lifeModuleNode(rules, c.id))
			}))
			.slice(0, opts.limit ?? 200);
	const out: RecordSummary[] = [];
	// Mentor spirits: category "Paragon" lists the paragons of technomancers, anything else mentors.
	const sources =
		kind === 'mentorSpirit'
			? ITEM_SOURCES.mentorSpirit.filter(([file]) =>
					opts.category === 'Paragon' ? file === 'paragons.xml' : file === 'mentors.xml'
				)
			: ITEM_SOURCES[kind];
	for (const [file, section] of sources) {
		for (const r of rules.bundle.files[file]?.[section] ?? []) {
			if (q && !r.name.toLowerCase().includes(q)) continue;
			if (opts.category && kind !== 'mentorSpirit' && r.category !== opts.category) continue;
			if (books.size && r.source && !books.has(r.source)) continue;
			if (textOf(r.node, 'hide') !== undefined) continue;
			out.push({
				id: r.id,
				name: r.name,
				category: r.category ?? '',
				source: r.source ?? '',
				page: r.page ?? '',
				cost: textOf(r.node, 'cost') ?? textOf(r.node, 'points'),
				karma: textOf(r.node, 'karma'),
				avail: textOf(r.node, 'avail'),
				rating: textOf(r.node, 'rating'),
				prompts: kind === 'mentorSpirit' ? mentorPrompts(r.node, opts.doc ?? {}) : undefined,
				prompt:
					opts.doc && kind !== 'mentorSpirit' ? itemPrompt(r.node, opts.doc, rules) : undefined
			});
		}
		// A metatype in metatypes.xml hides critters with the same name.
		if (kind === 'metatype') break;
	}
	out.sort((a, b) => a.name.localeCompare(b.name));
	return out.slice(0, opts.limit ?? 200);
}
