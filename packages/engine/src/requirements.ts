// SPDX-License-Identifier: GPL-3.0-or-later
// Requirements: whether a character may take an item (<required>, <forbidden>, limits).
// Port of Chummer/Backend/Static/SelectionShared.cs: RequirementsMetCoreAsync and
// TestNodeRequirementsAsync, with the helpers they call.
import { evaluate, standardRound } from '@chummer/expr';
import type { XmlNodeJson } from '@chummer/data';
import { childOf, childrenOf, innerText, textIn } from './bonus.ts';
import { valueOf, type Improvement } from './improvement.ts';

/** Anything with a name that requirements can point to by name or source id. */
export interface NamedItem {
	name: string;
	sourceId?: string;
	rating?: number;
	extra?: string;
}

export interface WareItem extends NamedItem {
	kind: 'Cyberware' | 'Bioware';
	category: string;
	/** Set on a modular limb part that is not plugged in. */
	plugsIntoModularMount?: string;
	/** Whether a modular item is currently equipped (true for anything not modular). */
	modularEquipped?: boolean;
	/** "Left" or "Right" for paired ware. */
	location?: string;
	grade?: string;
	/** CalculatedESS. */
	essence?: number;
	children?: readonly WareItem[];
}

export interface SkillView {
	/** DictionaryKey: name, plus " (specific)" for exotic skills. */
	name: string;
	sourceId?: string;
	rating: number;
	totalBaseRating: number;
	specializations?: readonly string[];
}

export interface MetamagicView extends NamedItem {
	source: 'Metamagic' | 'Echo';
	/** <forbidden><art> entries of its data node, used when arts are ignored. */
	forbiddenArts?: readonly string[];
}

/** What the requirement checks read from a character. Build it with the engine's results. */
export interface RequirementView {
	ignoreRules?: boolean;
	created?: boolean;
	usesPriorityTables?: boolean;
	improvements?: readonly Improvement[];
	/** Natural value and total value of an attribute, by abbreviation. */
	attribute: (abbrev: string) => { value: number; totalValue: number } | undefined;
	careerKarma?: number;
	nuyen?: number;
	essence?: number;
	initiateGrade?: number;
	submersionGrade?: number;
	streetCred?: number;
	notoriety?: number;
	magEnabled?: boolean;
	resEnabled?: boolean;
	depEnabled?: boolean;
	critterEnabled?: boolean;
	metatype?: string;
	metatypeId?: string;
	metatypeCategory?: string;
	metavariant?: string;
	metavariantId?: string;
	gameplayOption?: string;
	ignoreArt?: boolean;
	specialModificationLimit?: number;
	/** How many limbs of a kind ("arm", "leg", ...) the character has. */
	limbCount?: (limb: string) => number;
	qualities?: readonly NamedItem[];
	lifestyles?: readonly { baseLifestyle: string; qualities: readonly NamedItem[] }[];
	metamagics?: readonly MetamagicView[];
	arts?: readonly NamedItem[];
	enhancements?: readonly NamedItem[];
	powers?: readonly NamedItem[];
	critterPowers?: readonly NamedItem[];
	martialArts?: readonly (NamedItem & { techniques: readonly NamedItem[] })[];
	spells?: readonly (NamedItem & { category: string; descriptors: readonly string[] })[];
	aiPrograms?: readonly NamedItem[];
	/** Weapons, including underbarrel and vehicle weapons, with their special modification count. */
	weapons?: readonly (NamedItem & { specialModifications?: number })[];
	gear?: readonly NamedItem[];
	armor?: readonly (NamedItem & { mods: readonly NamedItem[] })[];
	vehicles?: readonly (NamedItem & { mods: readonly NamedItem[] })[];
	cyberware?: readonly WareItem[];
	skills?: readonly SkillView[];
	knowledgeSkills?: readonly SkillView[];
	skillGroups?: readonly { name: string; rating: number }[];
	tradition?: { name: string; sourceId?: string; spiritForm?: string };
	/** Looks up an English power name by id, for traditionspiritform. */
	powerNameById?: (id: string) => string | undefined;
}

/** The item a requirement is checked against, when there is one. */
export type RequirementParent =
	| { kind: 'lifestyle'; baseLifestyle: string; qualities: readonly NamedItem[] }
	| { kind: 'cyberware'; children: readonly WareItem[] }
	| { kind: 'weapon'; accessories: readonly NamedItem[] }
	| { kind: 'armor'; mods: readonly NamedItem[] }
	| { kind: 'vehicle'; mods: readonly NamedItem[] }
	| { kind: 'gear'; children: readonly NamedItem[] }
	| { kind: 'martialart'; techniques: readonly NamedItem[] };

export interface RequirementOptions {
	parent?: RequirementParent;
	/** A quality to leave out, e.g. the one being replaced. */
	ignoreQuality?: string;
	/** "Left" or "Right": limits then count only ware on that side, and limb counts are halved. */
	location?: string;
	ignoreLimit?: boolean;
}

export interface RequirementResult {
	met: boolean;
	/** Why not, in short phrases. Empty when met. */
	reasons: string[];
}

/** Requirement kinds this port cannot check; they count as not met. */
export const UNSUPPORTED_REQUIREMENTS = new Set(['weapondetails']);

const matches = (item: NamedItem, text: string) =>
	item.name === text || (!!item.sourceId && item.sourceId.toLowerCase() === text.toLowerCase());

interface RatingFilter {
	exact?: number;
	min: number;
	max: number;
	has: boolean;
}

/** Port of GetRequirementRatingFilter. */
function ratingFilter(node: XmlNodeJson): RatingFilter {
	const a = node.a ?? {};
	if (a.rating !== undefined) return { exact: int(a.rating), min: 0, max: Infinity, has: true };
	if (a.minrating !== undefined || a.maxrating !== undefined)
		return {
			min: a.minrating !== undefined ? int(a.minrating) : 0,
			max: a.maxrating !== undefined ? int(a.maxrating) : Infinity,
			has: true
		};
	return { min: 0, max: Infinity, has: false };
}

/** Port of MeetsRequirementRatingFilter. */
function meetsRating(rating: number, f: RatingFilter): boolean {
	if (!f.has) return true;
	if (f.exact !== undefined) return rating === f.exact;
	return rating >= f.min && rating <= f.max;
}

function int(s: string | undefined): number {
	const n = parseInt(s ?? '', 10);
	return Number.isNaN(n) ? 0 : n;
}

function dec(s: string | undefined): number {
	const n = parseFloat(s ?? '');
	return Number.isNaN(n) ? 0 : n;
}

function* allWare(list: readonly WareItem[] | undefined): Generator<WareItem> {
	for (const w of list ?? []) {
		yield w;
		yield* allWare(w.children);
	}
}

/** Replace {STR}, {STRBase} and limb tokens with numbers. Port of ProcessAttributesInXPath. */
function processAttributes(expr: string, view: RequirementView, location?: string): string {
	return expr.replace(/\{(\w+)\}/g, (whole, token: string) => {
		if (view.limbCount && /^(arm|leg|skull|torso)$/i.test(token)) {
			const n = view.limbCount(token.toLowerCase());
			return String(location ? Math.trunc(n / 2) : n);
		}
		const base = token.endsWith('Base');
		const a = view.attribute(base ? token.slice(0, -4) : token);
		if (!a) return whole;
		return String(base ? a.value : a.totalValue);
	});
}

function evalNumber(expr: string, view: RequirementView, location?: string): number | undefined {
	try {
		return evaluate(processAttributes(expr, view, location));
	} catch {
		return undefined;
	}
}

type Check = { met: boolean; label: string };

/**
 * Whether one requirement entry holds.
 * Port of SelectionShared.cs: TestNodeRequirementsAsync.
 */
export function testRequirement(
	node: XmlNodeJson,
	view: RequirementView,
	opts: RequirementOptions = {}
): Check {
	const text = innerText(node);
	const name = textIn(node, 'name') ?? '';
	const id = textIn(node, 'id') ?? '';
	const has = (list: readonly NamedItem[] | undefined, label: string): Check => ({
		met: (list ?? []).some((i) => matches(i, text)),
		label: `${label}: ${text}`
	});
	const parent = opts.parent;
	switch (node.n) {
		case 'attribute': {
			const a = view.attribute(name);
			const target = int(textIn(node, 'total'));
			const v = childOf(node, 'natural') ? (a?.value ?? 0) : (a?.totalValue ?? 0);
			return { met: v >= target, label: `${name} ${target}` };
		}
		case 'attributetotal': {
			const expr = textIn(node, 'attributes') ?? '';
			const target = int(textIn(node, 'val'));
			const v = evalNumber(expr, view);
			return {
				met: (v === undefined ? 0 : standardRound(v)) >= target,
				label: `${expr} ${target}`
			};
		}
		case 'careerkarma':
			return { met: (view.careerKarma ?? 0) >= int(text), label: `Career karma ${text}` };
		case 'chargenonly':
			return { met: !view.created, label: 'Only during creation' };
		case 'careeronly':
			return { met: !!view.created, label: 'Only in career mode' };
		case 'critterpower':
			return {
				met: !!view.critterEnabled && (view.critterPowers ?? []).some((p) => matches(p, text)),
				label: `Critter power: ${text}`
			};
		case 'bioware':
			return testWare(node, view, opts, 'Bioware', 'name', false, text);
		case 'cyberware':
			return testWare(node, view, opts, 'Cyberware', 'name', true, text);
		case 'biowarecategory':
			return testWare(node, view, opts, 'Bioware', 'category', true, text);
		case 'cyberwarecategory':
			return testWare(node, view, opts, 'Cyberware', 'category', true, text);
		case 'biowarecontains':
			return testWare(node, view, opts, 'Bioware', 'contains', false, text);
		case 'cyberwarecontains':
			return testWare(node, view, opts, 'Cyberware', 'contains', false, text);
		case 'damageresistance': {
			const dr =
				(view.attribute('BOD')?.totalValue ?? 0) +
				standardRound(
					valueOf(view.improvements ?? [], 'DamageResistance', { created: view.created }).value
				);
			return { met: dr >= int(text), label: `Damage resistance ${text}` };
		}
		case 'depenabled':
			return { met: !!view.depEnabled, label: 'Depth enabled' };
		case 'magenabled':
			return { met: !!view.magEnabled, label: 'Magic enabled' };
		case 'resenabled':
			return { met: !!view.resEnabled, label: 'Resonance enabled' };
		case 'ess': {
			const grades = node.a?.grade;
			const below = text.startsWith('-');
			const threshold = dec(below ? text.slice(1) : text);
			let value: number;
			if (grades) {
				const set = grades.split(',').filter(Boolean);
				value = (view.cyberware ?? [])
					.filter((w) => set.some((g) => (w.grade ?? '').includes(g)))
					.reduce((n, w) => n + (w.essence ?? 0), 0);
			} else value = view.essence ?? 0;
			return {
				met: below ? value < threshold : value >= threshold,
				label: `Essence ${below ? 'below ' + threshold : threshold}${grades ? ` (${grades})` : ''}`
			};
		}
		case 'echo':
			return {
				met: (view.metamagics ?? []).some((m) => matches(m, text) && m.source === 'Echo'),
				label: `Echo: ${text}`
			};
		case 'setting':
		case 'gameplayoption':
			return { met: view.gameplayOption === text, label: `Gameplay option: ${text}` };
		case 'gear':
			return testDataItem(node, view, parent, 'gear', text);
		case 'power':
			return testDataItem(node, view, parent, 'power', text);
		case 'armormod':
			return testDataItem(node, view, parent, 'armormod', text);
		case 'vehiclemod':
			return testDataItem(node, view, parent, 'vehiclemod', text);
		case 'group':
		case 'grouponeof': {
			const all = node.n === 'group';
			const results = (node.c ?? []).map((c) => testRequirement(c, view, opts));
			const met = all ? results.every((r) => r.met) : results.some((r) => r.met);
			return {
				met,
				label: `${all ? 'All of' : 'One of'} (${results.map((r) => r.label).join(', ')})`
			};
		}
		case 'initiategrade':
			return { met: (view.initiateGrade ?? 0) >= int(text), label: `Initiate grade ${text}` };
		case 'submersiongrade':
			return { met: (view.submersionGrade ?? 0) >= int(text), label: `Submersion grade ${text}` };
		case 'martialart':
			return has(view.martialArts, 'Martial art');
		case 'martialtechnique':
			return has(
				(view.martialArts ?? []).flatMap((m) => m.techniques),
				'Martial art technique'
			);
		case 'metamagic':
			return has(view.metamagics, 'Metamagic');
		case 'metamagicart':
		case 'art': {
			const label = `${node.n === 'art' ? 'Art' : 'Metamagic or art'}: ${text}`;
			if (view.ignoreArt) {
				if (node.n === 'art') return { met: true, label };
				// CHUMMER: with arts ignored, a metamagic art is met unless a metamagic forbids it.
				const forbidden = (view.metamagics ?? []).some((m) => m.forbiddenArts?.includes(text));
				return { met: !forbidden, label };
			}
			if ((view.arts ?? []).some((a) => matches(a, text))) return { met: true, label };
			if (node.n === 'metamagicart')
				return { met: (view.metamagics ?? []).some((m) => matches(m, text)), label };
			return { met: false, label };
		}
		case 'metatype':
			return {
				met: text === view.metatype || text === view.metatypeId,
				label: `Metatype: ${text}`
			};
		case 'metatypecategory':
			return { met: text === view.metatypeCategory, label: `Metatype category: ${text}` };
		case 'metavariant':
			return {
				met: text === view.metavariant || text === view.metavariantId,
				label: `Metavariant: ${text}`
			};
		case 'nuyen':
			return { met: (view.nuyen ?? 0) >= int(text), label: `Nuyen ${text}` };
		case 'onlyprioritygiven':
			return { met: !!view.usesPriorityTables, label: 'Priority build only' };
		case 'program':
			return has(view.aiPrograms, 'Program');
		case 'characterquality':
		case 'quality':
			return testQuality(node, view.qualities, opts.ignoreQuality, text, 'Quality');
		case 'lifestylequality': {
			const list =
				parent?.kind === 'lifestyle'
					? parent.qualities
					: (view.lifestyles ?? []).flatMap((l) => l.qualities);
			return testQuality(node, list, opts.ignoreQuality, text, 'Lifestyle quality');
		}
		case 'lifestyle':
			return {
				met:
					parent?.kind === 'lifestyle'
						? parent.baseLifestyle === text
						: (view.lifestyles ?? []).some((l) => l.baseLifestyle === text),
				label: `Lifestyle: ${text}`
			};
		case 'skill':
			return testSkill(node, view, name, id);
		case 'skilltotal': {
			const knowledge = !!childOf(node, 'type');
			const list = (knowledge ? view.knowledgeSkills : view.skills) ?? [];
			const names = (textIn(node, 'skills') ?? '').split('+').filter(Boolean);
			let total = 0;
			for (const n of names) {
				const s = list.find((k) => k.name === n || k.sourceId === n);
				if (s) total += s.rating;
			}
			const target = int(textIn(node, 'val'));
			return { met: total >= target, label: `${names.join(' + ')} ${target}` };
		}
		case 'skillgrouptotal': {
			const names = (textIn(node, 'skillgroups') ?? '').split('+').filter(Boolean);
			let total = 0;
			for (const n of names) total += view.skillGroups?.find((g) => g.name === n)?.rating ?? 0;
			const target = int(textIn(node, 'val'));
			return { met: total >= target, label: `${names.join(' + ')} groups ${target}` };
		}
		case 'specialmodificationlimit': {
			const mods = (view.weapons ?? []).reduce((n, w) => n + (w.specialModifications ?? 0), 0);
			return {
				met: mods + int(text) <= (view.specialModificationLimit ?? 0),
				label: 'Special modification limit'
			};
		}
		case 'spell':
			return has(view.spells, 'Spell');
		case 'spellcategory': {
			const target = int(textIn(node, 'count'));
			const n = (view.spells ?? []).filter((s) => s.category === name).length;
			return { met: n >= target, label: `${target} ${name} spells` };
		}
		case 'spelldescriptor': {
			const target = int(textIn(node, 'count'));
			const n = (view.spells ?? []).filter((s) => s.descriptors.includes(name)).length;
			return { met: n >= target, label: `${target} ${name} spells` };
		}
		case 'streetcredvsnotoriety':
			return {
				met: (view.streetCred ?? 0) >= (view.notoriety ?? 0),
				label: 'Street cred at least notoriety'
			};
		case 'tradition': {
			const t = view.tradition;
			return { met: !!t && matches(t, text), label: `Tradition: ${text}` };
		}
		case 'traditionspiritform': {
			const form = view.tradition?.spiritForm;
			const label = `Spirit form: ${text}`;
			if (form === text) return { met: true, label };
			if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(text))
				return { met: false, label };
			return { met: !!form && form === view.powerNameById?.(text), label };
		}
		case 'weapon':
			return has(view.weapons, 'Weapon');
		case 'accessory':
			if (parent?.kind === 'weapon') return has(parent.accessories, 'Accessory');
			return { met: false, label: `Accessory: ${text}` };
		default:
			// CHUMMER: unknown kinds (and weapondetails, which needs the filter engine) fail.
			return { met: false, label: `${node.n}: ${text}` };
	}
}

/** Port of TestInstalledCharacterQualityRequirementCoreAsync and InstalledQualityEntryMatchesRequirement. */
function testQuality(
	node: XmlNodeJson,
	list: readonly NamedItem[] | undefined,
	ignore: string | undefined,
	text: string,
	label: string
): Check {
	const extra = node.a?.extra ?? '';
	const met = (list ?? []).some(
		(q) =>
			matches(q, text) &&
			!(ignore && (q.name === ignore || q.sourceId === ignore)) &&
			(!extra || q.extra === extra)
	);
	return { met, label: `${label}: ${text}${extra ? ` (${extra})` : ''}` };
}

/** Port of TestInstalledWareRequirementCoreAsync and InstalledCyberwareMatchesRequirement. */
function testWare(
	node: XmlNodeJson,
	view: RequirementView,
	opts: RequirementOptions,
	kind: WareItem['kind'],
	mode: 'name' | 'contains' | 'category',
	allowSameParent: boolean,
	text: string
): Check {
	const count = node.a?.count !== undefined ? int(node.a.count) : 1;
	const filter = ratingFilter(node);
	const select = node.a?.select ?? '';
	const label = `${kind}${mode === 'category' ? ' category' : ''}: ${text}`;
	const ok = (w: WareItem, sameParent: boolean) => {
		if (!sameParent) {
			if (w.kind !== kind) return false;
			if (w.plugsIntoModularMount) return false;
			if (select && w.extra !== select) return false;
		}
		if (!meetsRating(w.rating ?? 0, filter)) return false;
		if (mode === 'name') return matches(w, text);
		if (mode === 'contains') return w.name.includes(text);
		return w.category === text;
	};
	if (allowSameParent && node.a?.sameparent === 'True') {
		const p = opts.parent;
		return { met: p?.kind === 'cyberware' && p.children.some((c) => ok(c, true)), label };
	}
	let n = 0;
	for (const w of allWare(view.cyberware)) if (ok(w, false)) n++;
	return { met: n >= count, label: count > 1 ? `${label} x${count}` : label };
}

/** Port of TestInstalledDataItemRequirementCoreAsync. */
function testDataItem(
	node: XmlNodeJson,
	view: RequirementView,
	parent: RequirementParent | undefined,
	kind: 'gear' | 'power' | 'armormod' | 'vehiclemod',
	text: string
): Check {
	const filter = ratingFilter(node);
	const ok = (i: NamedItem) => matches(i, text) && meetsRating(i.rating ?? 0, filter);
	const sameParent = node.a?.sameparent === 'True';
	const labels = { gear: 'Gear', power: 'Power', armormod: 'Armor mod', vehiclemod: 'Vehicle mod' };
	const label = `${labels[kind]}: ${text}`;
	switch (kind) {
		case 'gear':
			if (sameParent) return { met: parent?.kind === 'gear' && parent.children.some(ok), label };
			return { met: (view.gear ?? []).some(ok), label };
		case 'power':
			return { met: (view.powers ?? []).some(ok), label };
		case 'armormod':
			if (sameParent) return { met: parent?.kind === 'armor' && parent.mods.some(ok), label };
			return { met: (view.armor ?? []).some((a) => a.mods.some(ok)), label };
		case 'vehiclemod':
			if (sameParent) return { met: parent?.kind === 'vehicle' && parent.mods.some(ok), label };
			return { met: (view.vehicles ?? []).some((v) => v.mods.some(ok)), label };
	}
}

/** The skill case of TestNodeRequirementsAsync. */
function testSkill(node: XmlNodeJson, view: RequirementView, name: string, id: string): Check {
	const spec = textIn(node, 'spec');
	const target = int(textIn(node, 'val'));
	const label = `${name || id}${spec ? ` (${spec})` : ''}${textIn(node, 'val') ? ` ${target}` : ''}`;
	const hasSpec = (s: SkillView) => !spec || (s.specializations ?? []).includes(spec);
	if (childOf(node, 'type')) {
		const met = (view.knowledgeSkills ?? []).some(
			(s) =>
				((!!id && s.sourceId?.toLowerCase() === id.toLowerCase()) || s.name === name) &&
				hasSpec(s) &&
				s.totalBaseRating >= target
		);
		return { met, label };
	}
	const skills = view.skills ?? [];
	let skill: SkillView | undefined;
	if (id) skill = skills.find((s) => s.sourceId?.toLowerCase() === id.toLowerCase());
	else if (name) {
		skill = skills.find((s) => s.name === name);
		// Exotic skills are stored as "Name (Specific)".
		if (!skill && spec) skill = skills.find((s) => s.name === `${name} (${spec})`);
	}
	if (!skill) return { met: false, label };
	// CHUMMER: an exotic skill found by its specific name counts as having that specialization.
	const specMet = !spec || hasSpec(skill) || skill.name === `${name} (${spec})`;
	return { met: specMet && skill.totalBaseRating >= target, label };
}

/** Default <limit> when an item has none. Port of the limit section of RequirementsMetCoreAsync. */
function defaultLimit(node: XmlNodeJson): string {
	switch (node.n) {
		case 'quality':
		case 'martialart':
		case 'technique':
		case 'cyberware':
		case 'bioware':
			return '1';
		case 'lifestylequality':
			return childOf(node, 'allowmultiple') ? 'False' : '1';
		default:
			return 'False';
	}
}

function itemsForLimit(
	node: XmlNodeJson,
	view: RequirementView,
	opts: RequirementOptions
): readonly NamedItem[] | undefined {
	const notIgnored = (q: NamedItem) =>
		!opts.ignoreQuality || (q.name !== opts.ignoreQuality && q.sourceId !== opts.ignoreQuality);
	switch (node.n.toUpperCase()) {
		case 'CHARACTERQUALITY':
		case 'QUALITY':
			return (view.qualities ?? []).filter(notIgnored);
		case 'LIFESTYLEQUALITY':
			return (
				opts.parent?.kind === 'lifestyle'
					? opts.parent.qualities
					: (view.lifestyles ?? []).flatMap((l) => l.qualities)
			).filter(notIgnored);
		case 'ECHO':
		case 'METAMAGIC':
			return view.metamagics ?? [];
		case 'ART':
			return view.arts ?? [];
		case 'ENHANCEMENT':
			return view.enhancements ?? [];
		case 'POWER':
			return view.powers ?? [];
		case 'CRITTERPOWER':
			return view.critterPowers ?? [];
		case 'MARTIALART':
			return view.martialArts ?? [];
		case 'TECHNIQUE':
			return opts.parent?.kind === 'martialart'
				? opts.parent.techniques
				: (view.martialArts ?? []).flatMap((m) => m.techniques);
		default:
			return undefined;
	}
}

/** Whether taking one more of this item would go over its limit. */
function overLimit(node: XmlNodeJson, view: RequirementView, opts: RequirementOptions): boolean {
	let limitText = textIn(node, 'chargenlimit') ?? '';
	if (!limitText.trim() || view.created) {
		limitText = textIn(node, 'limit') ?? '';
		if (!limitText.trim()) limitText = defaultLimit(node);
	}
	if (limitText === 'False') return false;
	const n = Number(limitText);
	let limit: number;
	if (limitText.trim() !== '' && !Number.isNaN(n)) limit = standardRound(n);
	else {
		const v = evalNumber(limitText, view, opts.location);
		limit = v === undefined ? 1 : standardRound(v);
	}
	const list = itemsForLimit(node, view, opts);
	const ware = node.n === 'cyberware' || node.n === 'bioware';
	if (!list && !ware) return false;
	const nodeId = textIn(node, 'id') ?? '';
	const nodeName = textIn(node, 'name') ?? '';
	const extendedText = textIn(node, 'limitwithinclusions');
	const extendedLimit = extendedText ? int(extendedText) : limit;
	const wareOk = (w: WareItem) =>
		(!opts.location || w.location === opts.location) &&
		!w.plugsIntoModularMount &&
		w.modularEquipped !== false;
	let count = 0;
	let extended = 0;
	const include = childOf(node, 'includeinlimit');
	if (include) {
		const names = new Set<string>([nodeId, nodeName, ...(include.c ?? []).map(innerText)]);
		names.delete('');
		if (ware) {
			for (const w of allWare(view.cyberware)) {
				if (!names.has(w.name) && !names.has(w.sourceId ?? '')) continue;
				if (!wareOk(w)) continue;
				if (nodeName === w.name || nodeId === w.sourceId) count++;
				extended++;
			}
		} else {
			for (const i of list ?? []) {
				if (!names.has(i.name) && !names.has(i.sourceId ?? '')) continue;
				// CHUMMER: both name and id must match here, unlike the other branches.
				if (nodeName === i.name && nodeId === (i.sourceId ?? '')) count++;
				extended++;
			}
		}
	} else if (ware) {
		for (const w of allWare(view.cyberware)) {
			if (nodeName !== w.name && nodeId !== w.sourceId) continue;
			if (wareOk(w)) count++;
		}
	} else {
		for (const i of list ?? [])
			if (nodeName === i.name || (!!i.sourceId && nodeId === i.sourceId)) count++;
	}
	return count >= limit || (!!include && extended >= extendedLimit);
}

/**
 * Whether a character meets an item's requirements: creation or career restrictions, its limit,
 * <forbidden> and <required>. Port of SelectionShared.cs: RequirementsMetCoreAsync.
 */
export function requirementsMet(
	item: XmlNodeJson,
	view: RequirementView,
	opts: RequirementOptions = {}
): RequirementResult {
	if (view.ignoreRules) return { met: true, reasons: [] };
	const reasons: string[] = [];
	if (view.created) {
		if (childOf(item, 'chargenonly')) return { met: false, reasons: ['Only during creation'] };
	} else {
		if (childOf(item, 'careeronly')) return { met: false, reasons: ['Only in career mode'] };
		if (view.usesPriorityTables && childOf(item, 'onlyprioritygiven'))
			return { met: false, reasons: ['Only from priorities'] };
	}
	if (!opts.ignoreLimit && overLimit(item, view, opts))
		return { met: false, reasons: ['Limit reached'] };

	const forbidden = childOf(item, 'forbidden');
	for (const oneOf of forbidden ? childrenOf(forbidden, 'oneof') : []) {
		for (const c of oneOf.c ?? []) {
			const r = testRequirement(c, view, opts);
			if (r.met) return { met: false, reasons: [`Forbidden: ${r.label}`] };
		}
	}

	const required = childOf(item, 'required');
	if (required) {
		for (const oneOf of childrenOf(required, 'oneof')) {
			const results = (oneOf.c ?? []).map((c) => testRequirement(c, view, opts));
			if (!results.some((r) => r.met))
				reasons.push(`One of: ${results.map((r) => r.label).join(', ')}`);
		}
		for (const allOf of childrenOf(required, 'allof')) {
			const failed = (allOf.c ?? [])
				.map((c) => testRequirement(c, view, opts))
				.filter((r) => !r.met);
			if (failed.length) reasons.push(`All of: ${failed.map((r) => r.label).join(', ')}`);
		}
	}
	return { met: reasons.length === 0, reasons };
}
