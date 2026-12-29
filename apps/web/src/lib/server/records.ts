// SPDX-License-Identifier: GPL-3.0-or-later
// Rules records for the pickers: a short summary of each record of one kind, searchable.
import { ITEM_SOURCES, textOf, type ItemKind, type RulesIndex } from '@chummer/data';
import {
	accessoryFits,
	allowedTechniques,
	effectSummary,
	collectImprovements,
	metamagicAllowed,
	spellAllowed,
	lifestyleQualityAllowed,
	requirementNode,
	allowedSides,
	itemPrompt,
	learningKarma,
	lifeModuleChoices,
	lifeModuleNode,
	lifeModulePrompts,
	mentorPrompts,
	requirementParent,
	requirementsMet,
	requirementView,
	type Character,
	type Improvement,
	type ItemPrompt,
	type LearnKind,
	type RequirementView
} from '@chummer/engine';
import { availText, numberText, priceText, ratingsOf, type Ratings } from '../rules/ranges.ts';

export interface RecordSummary {
	id: string;
	name: string;
	category: string;
	source: string;
	page: string;
	/** What it costs in nuyen, over its ratings: "39,000 to 217,000¥". */
	price?: string;
	/** Power points, for adept powers. */
	points?: string;
	/** Karma at creation, in the data's own words. */
	karma?: string;
	/** Karma to learn it, for a character in play. */
	cost?: number;
	avail?: string;
	/** The numbers to compare by, e.g. a weapon's damage and accuracy. */
	stats?: string;
	/** What the item does, from its bonuses. */
	effects?: string;
	/** The description people on this server wrote for it. */
	description?: string;
	/** The data file it is in, which with the id names the record. */
	file?: string;
	/** Life modules and mentor spirits: what the player chooses when adding it. */
	prompts?: { label: string; options: string[] }[];
	/** What the item's bonus asks for when it is added (needs the character). */
	prompt?: ItemPrompt;
	/** Why the character may not take it (unmet requirements), when it is checked. */
	unmet?: string[];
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
	'lifestyleQuality',
	'martialArt',
	'technique',
	'metamagic',
	'echo',
	'art',
	'mentorSpirit',
	'drug',
	'aiProgram',
	'critterPower',
	'enhancement',
	'skill',
	'metatype',
	'tradition',
	'lifeModule'
] as const satisfies readonly (ItemKind | 'lifeModule')[];
export type PickerKind = (typeof PICKER_KINDS)[number];

export interface RecordPage {
	records: RecordSummary[];
	/** How many match, which can be more than are listed. */
	total: number;
	/** The categories the search finds, whichever one is picked. */
	categories: string[];
}

/** Better matches of a search come first: the exact name, then names and words starting with it. */
function rank(name: string, q: string): number {
	const n = name.toLowerCase();
	if (!q || n === q) return 0;
	if (n.startsWith(q)) return 1;
	return n.includes(` ${q}`) ? 2 : 3;
}

/** Names such as "[Custom Cyberdeck] Attack" go after those that start with a letter or number. */
const odd = (name: string) => Number(!/^[\p{L}\p{N}"'“]/u.test(name));

/** The first records of a kind (listRecordPage). */
export const listRecords = (...args: Parameters<typeof listRecordPage>): RecordSummary[] =>
	listRecordPage(...args).records;

/** Records of a kind, filtered by a search string and the ruleset's books. */
export function listRecordPage(
	rules: RulesIndex,
	kind: PickerKind,
	opts: {
		q?: string;
		category?: string;
		limit?: number;
		/** The character, for the choices it can take (mentor bonuses, attributes, skills). */
		doc?: Character;
		/** The item a child item goes into: its requirements and side depend on it. */
		parentId?: string;
		/** The character's requirement view, when the caller has its improvements. */
		view?: RequirementView;
		/** The character's improvements, when the caller has them. */
		improvements?: readonly Improvement[];
	} = {}
): RecordPage {
	const q = opts.q?.trim().toLowerCase() ?? '';
	const books = new Set(rules.bundle.enabledBooks);
	if (kind === 'lifeModule') {
		const modules = lifeModuleChoices(rules, opts.category || undefined)
			.filter((c) => !q || `${c.module ?? ''} ${c.name}`.toLowerCase().includes(q))
			.map((c) => ({
				id: c.id,
				name: c.name,
				category: c.module ?? c.stage,
				source: c.source,
				page: c.page,
				karma: String(c.karma),
				prompts: lifeModulePrompts(lifeModuleNode(rules, c.id))
			}));
		return { records: modules.slice(0, opts.limit ?? 200), total: modules.length, categories: [] };
	}
	const categories = new Set<string>();
	const out: RecordSummary[] = [];
	const doc = opts.doc;
	const view = doc && (opts.view ?? requirementView(doc, rules));
	const learned = learnKind(kind);
	const karmaOf =
		doc?.created && learned
			? learningKarma(doc, rules, { improvements: opts.improvements, view })
			: undefined;
	const parent = doc && requirementParent(doc, rules, kind, opts.parentId);
	// Accessories that do not fit the weapon are left out, as Chummer's accessory list does.
	const weapon =
		doc && opts.parentId && kind === 'accessory'
			? findWeapon(doc.weapons, opts.parentId)
			: undefined;
	// Techniques the martial art teaches and does not know yet.
	const art =
		doc && opts.parentId && kind === 'technique'
			? doc.martialArts.find((m) => m.id === opts.parentId)
			: undefined;
	const techniques = art
		? allowedTechniques(rules.find('martialArt', art.sourceId, art.name)?.node, art, rules)
		: undefined;
	// Metamagics: the grade they are for, against the tradition's MetamagicLimit.
	const metaGrade =
		doc && opts.parentId && kind === 'metamagic'
			? doc.initiationGrades.find((g) => g.id === opts.parentId)?.grade
			: undefined;
	const metaImprovements =
		doc && (metaGrade !== undefined || kind === 'spell')
			? collectImprovements(doc, rules).improvements
			: [];
	const parentSide =
		doc && opts.parentId && (kind === 'cyberware' || kind === 'bioware')
			? findWare(doc.cyberware, opts.parentId)?.location
			: undefined;
	// Advanced lifestyles take any lifestyle quality.
	const lifestyleStyle =
		doc && opts.parentId && kind === 'lifestyleQuality'
			? doc.lifestyles.find((l) => l.id === opts.parentId)?.styleType
			: undefined;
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
			if (books.size && r.source && !books.has(r.source)) continue;
			if (textOf(r.node, 'hide') !== undefined) continue;
			if (weapon && !accessoryFits(weapon, r.node, rules)) continue;
			if (techniques && !techniques.includes(r.name)) continue;
			// Spells a tradition or talent keeps out are not offered, as in Chummer's spell list.
			if (doc && kind === 'spell' && !spellAllowed(r.node, metaImprovements)) continue;
			if (
				doc &&
				kind === 'metamagic' &&
				!metamagicAllowed(doc, r.node, metaGrade, metaImprovements)
			)
				continue;
			// Standard lifestyles list core qualities and contracts, as Chummer's picker does.
			if (kind === 'lifestyleQuality' && !lifestyleQualityAllowed(r.node, lifestyleStyle)) continue;
			if (kind !== 'mentorSpirit') {
				if (r.category) categories.add(r.category);
				if (opts.category && r.category !== opts.category) continue;
			}
			const ratings = ratingsOf({
				minrating: textOf(r.node, 'minrating'),
				rating: textOf(r.node, 'rating'),
				maxrating: textOf(r.node, 'maxrating')
			});
			const cost = karmaOf?.(learned!, r, opts.parentId);
			out.push({
				id: r.id,
				name: r.name,
				category: r.category ?? '',
				source: r.source ?? '',
				page: r.page ?? '',
				price: priceText(textOf(r.node, 'cost'), ratings) || undefined,
				points: kind === 'power' ? textOf(r.node, 'points') : undefined,
				karma: textOf(r.node, 'karma'),
				cost: cost === -1 ? undefined : cost,
				avail: availText(textOf(r.node, 'avail'), ratings) || undefined,
				stats: recordStats(kind, r.node, ratings),
				effects: effectSummary(r, kind, rules) || undefined,
				file,
				prompts: kind === 'mentorSpirit' ? mentorPrompts(r.node, opts.doc ?? {}) : undefined,
				prompt:
					doc && kind !== 'mentorSpirit'
						? itemPrompt(r.node, doc, rules, {
								skills: view?.skills,
								parentSide,
								sides:
									view && textOf(r.node, 'selectside') !== undefined
										? allowedSides(r.node, view, parent)
										: undefined
							})
						: undefined,
				unmet:
					view && !CHECKLESS.has(kind)
						? unmetReasons(requirementNode(kind, r.node), view, parent)
						: cost === -1
							? ['already at its maximum']
							: undefined
			});
		}
		// A metatype in metatypes.xml hides critters with the same name.
		if (kind === 'metatype') break;
	}
	// Items the character can take first, like Chummer's "show only available" lists.
	out.sort(
		(a, b) =>
			Number(!!a.unmet) - Number(!!b.unmet) ||
			rank(a.name, q) - rank(b.name, q) ||
			odd(a.name) - odd(b.name) ||
			a.name.localeCompare(b.name)
	);
	return {
		records: out.slice(0, opts.limit ?? 200),
		total: out.length,
		categories: [...categories].sort((a, b) => a.localeCompare(b))
	};
}

/** The fields players compare items of a kind by, in the data's own words. */
const STATS: Partial<Record<PickerKind, [label: string, field: string][]>> = {
	weapon: [
		['DV', 'damage'],
		['AP', 'ap'],
		['Acc', 'accuracy'],
		['', 'mode'],
		['Ammo', 'ammo']
	],
	armor: [
		['Armor', 'armor'],
		['Capacity', 'armorcapacity']
	],
	cyberware: [['Essence', 'ess']],
	bioware: [['Essence', 'ess']],
	spell: [
		['Range', 'range'],
		['Drain', 'dv']
	],
	complexForm: [
		['Target', 'target'],
		['Fading', 'fv']
	],
	vehicle: [
		['Handling', 'handling'],
		['Speed', 'speed'],
		['Body', 'body'],
		['Armor', 'armor']
	]
};

function recordStats(
	kind: PickerKind,
	node: Parameters<typeof textOf>[0],
	ratings: Ratings
): string | undefined {
	const parts = (STATS[kind] ?? []).flatMap(([label, field]) => {
		const text = textOf(node, field);
		const value = field === 'ess' && text ? numberText(text, ratings) : text;
		return value && value !== '0' && value !== '-' ? [`${label} ${value}`.trim()] : [];
	});
	return parts.length ? parts.join(' · ') : undefined;
}

const LEARNED: readonly LearnKind[] = [
	'skill',
	'spell',
	'complexForm',
	'martialArt',
	'technique',
	'quality',
	'metamagic',
	'echo',
	'art',
	'enhancement',
	'aiProgram',
	'critterPower'
];
/** The kind as something learned for karma in play. */
const learnKind = (kind: PickerKind) => LEARNED.find((k) => k === kind);

/** Kinds not added with addItem: their own commands check them. */
const CHECKLESS = new Set<PickerKind>(['skill', 'metatype', 'tradition']);

function unmetReasons(
	node: Parameters<typeof requirementsMet>[0],
	view: RequirementView,
	parent: ReturnType<typeof requirementParent>
): string[] | undefined {
	// The side is chosen after picking; Chummer checks each side then.
	const r = requirementsMet(node, view, { parent });
	return r.met ? undefined : r.reasons;
}

function findWare(
	list: Character['cyberware'],
	id: string
): Character['cyberware'][number] | undefined {
	for (const w of list) {
		if (w.id === id) return w;
		const hit = findWare(w.children, id);
		if (hit) return hit;
	}
	return undefined;
}

function findWeapon(
	list: Character['weapons'],
	id: string
): Character['weapons'][number] | undefined {
	for (const w of list) {
		if (w.id === id) return w;
		const hit = findWeapon(w.underbarrel, id);
		if (hit) return hit;
	}
	return undefined;
}
