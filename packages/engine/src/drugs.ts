// SPDX-License-Identifier: GPL-3.0-or-later
// Drugs: catalog drugs from drugs.xml and custom drugs built from drugcomponents.xml.
// Port of Chummer/Backend/Equipment/Drugs.cs (Drug, DrugComponent, DrugEffect) and
// Chummer/Backend/Equipment/DrugBonusCompiler.cs.
import {
	childNode,
	childNodes,
	nodeText,
	numberOf,
	textOf,
	type RulesIndex,
	type XmlNodeJson
} from '@chummer/data';
import { evaluate, needsEvaluation, parseAvailability, standardRound } from '@chummer/expr';
import { createImprovements, type BonusInput } from './bonus.ts';
import type { Character } from './character.ts';
import { improvement, type Improvement } from './improvement.ts';

export type Drug = Character['drugs'][number];
type Component = Drug['components'][number];

export class DrugError extends Error {}

export type DrugCommand =
	/** Take a dose: one fewer in stock, and the drug's effects apply. */
	| { type: 'useDose'; id: string }
	/** Turn a drug's effects on or off (Chummer's improvement group for the drug). */
	| { type: 'setDrugActive'; id: string; active: boolean };

/** One level of a component's effect. Port of Drugs.cs: DrugEffect. */
export interface DrugEffect {
	level: number;
	attributes: Record<string, number>;
	limits: Record<string, number>;
	qualities: { name: string; rating: number; select?: string }[];
	specificSkills: XmlNodeJson[];
	infos: string[];
	initiative: number;
	initiativeDice: number;
	crashDamage: number;
	speed: number;
	duration: number;
}

const int = (s: string | undefined) => {
	const n = Number.parseInt(s ?? '', 10);
	return Number.isFinite(n) ? n : 0;
};

/** Port of DrugComponent.LoadCoreAsync: the <effects><effect> list of a component. */
export function componentEffects(node: XmlNodeJson | undefined): DrugEffect[] {
	return childNodes(childNode(node, 'effects'), 'effect').map((e) => {
		const out: DrugEffect = {
			level: numberOf(e, 'level'),
			attributes: {},
			limits: {},
			qualities: [],
			specificSkills: [],
			infos: [],
			initiative: 0,
			initiativeDice: 0,
			crashDamage: 0,
			speed: 0,
			duration: 0
		};
		for (const c of e.c ?? []) {
			const name = textOf(c, 'name') ?? '';
			switch (c.n.toLowerCase()) {
				case 'attribute':
					if (name) out.attributes[name] = int(textOf(c, 'value'));
					break;
				case 'limit':
					if (name) out.limits[name] = int(textOf(c, 'value'));
					break;
				case 'quality':
					out.qualities.push({
						name: nodeText(c).trim(),
						rating: int(c.a?.rating) || 1,
						...(c.a?.select ? { select: c.a.select } : {})
					});
					break;
				case 'specificskill':
					out.specificSkills.push(c);
					break;
				case 'info':
					out.infos.push(nodeText(c));
					break;
				case 'initiative':
					out.initiative = int(nodeText(c));
					break;
				case 'initiativedice':
					out.initiativeDice = int(nodeText(c));
					break;
				case 'crashdamage':
					out.crashDamage = int(nodeText(c));
					break;
				case 'speed':
					out.speed = int(nodeText(c));
					break;
				case 'duration':
					out.duration = int(nodeText(c));
					break;
			}
		}
		return out;
	});
}

const componentNode = (rules: RulesIndex, c: { sourceId?: string; name: string }) =>
	rules.find('drugComponent', c.sourceId ?? '', c.name)?.node;

/** Port of DrugComponent.ActiveDrugEffect: the effect for the component's level. */
export function activeEffect(rules: RulesIndex, c: Component): DrugEffect | undefined {
	return componentEffects(componentNode(rules, c)).find((e) => e.level === c.level);
}

const catalogNode = (rules: RulesIndex, d: Drug) =>
	d.components.length ? undefined : rules.find('drug', d.sourceId, d.name)?.node;

const drugCategory = (d: Drug, node: XmlNodeJson | undefined) =>
	d.category ?? (d.components.length ? 'Custom Drugs' : (textOf(node, 'category') ?? 'Drugs'));

/**
 * What a drug adds to each attribute it raises. Port of Drugs.cs: GetPositiveAttributeModifierBonus
 * and PositiveAttributeModifierAppliesToCategory.
 */
function positiveBonus(improvements: readonly Improvement[], category: string): number {
	const plain = (s: string) => s.toLowerCase().replace(/^custom drug$/, 'custom drugs');
	return improvements
		.filter(
			(i) =>
				i.enabled &&
				i.type === 'DrugPositiveAttributeModifier' &&
				(['*', 'all'].includes(i.improvedName.toLowerCase()) ||
					plain(i.improvedName) === plain(category))
		)
		.reduce((n, i) => n + (i.value || i.augmented) * i.rating, 0);
}

export interface DrugStats {
	id: string;
	name: string;
	category: string;
	grade: string;
	qty: number;
	active: boolean;
	custom: boolean;
	/** Per dose, after any black market discount. */
	cost: number;
	totalCost: number;
	avail: string;
	addictionType: string;
	addictionRating: number;
	addictionThreshold: number;
	vectors: string;
	/** Seconds; 0 is immediate. */
	speed: number;
	/** Seconds; 0 when the drug gives none. */
	duration: number;
	/** The duration as the data gives it when it rolls dice, such as "{D6}*600". */
	durationDice?: string;
	crashDamage: number;
	attributes: Record<string, number>;
	limits: Record<string, number>;
	initiative: number;
	initiativeDice: number;
	qualities: { name: string; rating: number }[];
	infos: string[];
	components: { id: string; name: string; category: string; level: number }[];
	source?: string;
	page?: string;
}

function sumInto(into: Record<string, number>, from: Record<string, number>) {
	for (const [k, v] of Object.entries(from)) into[k] = (into[k] ?? 0) + v;
}

/** Duration in seconds, for a {BOD}-style expression or a plain number. */
function seconds(expr: string | undefined, attribute: (abbrev: string) => number): number {
	if (!expr?.trim()) return 0;
	const filled = expr.replace(/\{(\w+)\}/g, (_, a: string) => String(attribute(a)));
	try {
		return needsEvaluation(filled) ? evaluate(filled) : Number(filled) || 0;
	} catch {
		return 0;
	}
}

/**
 * What a drug costs and does. Port of Drug.Cost, TotalAvailTuple, AddictionRating,
 * AddictionThreshold, Attributes, Limits, Qualities, Initiative, InitiativeDice, Speed, Duration
 * and CrashDamage.
 */
export function drugStats(
	d: Drug,
	rules: RulesIndex,
	opts: { attribute?: (abbrev: string) => number; improvements?: readonly Improvement[] } = {}
): DrugStats {
	const attribute = opts.attribute ?? (() => 0);
	const imps = (opts.improvements ?? []).filter((i) => i.enabled);
	const node = catalogNode(rules, d);
	const category = drugCategory(d, node);
	const effects = d.components.map((c) => ({
		c,
		node: componentNode(rules, c),
		e: activeEffect(rules, c)
	}));
	const active = effects.filter((x) => x.e);
	const custom = d.components.length > 0;

	// Port of Drug.Cost: the components' CostPerLevel, or the catalog cost; 10% off when discounted.
	// CHUMMER: only components with an effect for their level count, so effectless enhancers are free.
	let cost = custom
		? active.reduce(
				(n, x) =>
					n + seconds(textOf(x.node, 'cost')?.replace(/Level/g, String(x.c.level)), attribute),
				0
			)
		: numberOf(node, 'cost');
	if (d.discounted) cost *= 0.9;

	// Port of Drug.TotalAvailTuple: the drug's own availability plus every component's.
	const own = parseAvailability(textOf(node, 'avail') ?? textOf(node, 'availability') ?? '0');
	let value = own.value;
	let suffix: string = own.suffix;
	for (const x of effects) {
		const a = parseAvailability(textOf(x.node, 'availability') ?? '0');
		if (a.addToParent) value += a.value;
		if (a.suffix === 'F') suffix = 'F';
		else if (suffix !== 'F' && a.suffix === 'R') suffix = 'R';
	}

	const attributes: Record<string, number> = {};
	const limits: Record<string, number> = {};
	const qualities: DrugStats['qualities'] = [];
	const infos: string[] = [];
	let initiative = 0;
	let initiativeDice = 0;
	let crashDamage = 0;
	let componentSpeed = 0;
	let componentDuration = 0;
	for (const { e } of active) {
		sumInto(attributes, e!.attributes);
		sumInto(limits, e!.limits);
		for (const q of e!.qualities)
			if (!qualities.some((x) => x.name === q.name))
				qualities.push({ name: q.name, rating: q.rating });
		infos.push(...e!.infos);
		initiative += e!.initiative;
		initiativeDice += e!.initiativeDice;
		crashDamage += e!.crashDamage;
		componentSpeed += e!.speed;
		componentDuration += e!.duration;
	}
	if (!custom) {
		// Catalog drugs list their effects as a bonus.
		const bonus = childNode(node, 'bonus');
		for (const c of bonus?.c ?? []) {
			const name = textOf(c, 'name') ?? '';
			if (c.n === 'attribute' && name)
				attributes[name] = (attributes[name] ?? 0) + int(textOf(c, 'value') ?? textOf(c, 'val'));
			else if (c.n === 'limit' && name)
				limits[name] = (limits[name] ?? 0) + int(textOf(c, 'value'));
			else if (c.n === 'quality')
				qualities.push({ name: nodeText(c).trim(), rating: int(c.a?.rating) || 1 });
			else if (c.n === 'initiative') initiative += int(nodeText(c));
			else if (c.n === 'initiativedice' || c.n === 'initiativepass')
				initiativeDice += int(nodeText(c));
		}
	}

	// Port of Drug.Speed: the catalog speed, or the components' sum.
	const catalogSpeed = textOf(node, 'speed');
	const speed = catalogSpeed !== undefined ? int(catalogSpeed) : componentSpeed;
	// Port of Drug.Duration: the expression plus the components, DrugDuration improvements and the
	// DrugDurationMultiplier ones.
	let duration =
		seconds(textOf(node, 'duration'), attribute) +
		componentDuration +
		imps.filter((i) => i.type === 'DrugDuration').reduce((n, i) => n + i.value, 0);
	const multipliers = imps.filter((i) => i.type === 'DrugDurationMultiplier');
	if (multipliers.length) {
		let m = 1;
		for (const i of multipliers) m -= 1 - i.value / 100;
		duration *= 1 - m;
	}

	// Port of GetDisplayAttributeModifierAsync: what raises an attribute raises it more with Narco.
	const more = positiveBonus(imps, category);
	for (const [name, v] of Object.entries(attributes)) if (v > 0) attributes[name] = v + more;

	const rating = custom
		? active.reduce((n, x) => n + numberOf(x.node, 'rating'), 0)
		: numberOf(node, 'rating');
	const threshold = custom
		? active.reduce((n, x) => n + numberOf(x.node, 'threshold'), 0)
		: numberOf(node, 'threshold');
	return {
		id: d.id,
		name: d.name,
		category,
		grade: d.grade,
		qty: d.qty,
		active: !!d.active,
		custom,
		cost,
		totalCost: cost * d.qty,
		avail: `${Math.max(0, value)}${suffix}`,
		addictionType: textOf(node, 'addictiontype') ?? (custom ? 'Both' : ''),
		addictionRating: rating,
		addictionThreshold: threshold,
		vectors: textOf(node, 'vectors') ?? '',
		speed,
		duration: standardRound(duration),
		...(/\{D\d*\}/.test(textOf(node, 'duration') ?? '')
			? { durationDice: textOf(node, 'duration') }
			: {}),
		crashDamage,
		attributes,
		limits,
		initiative,
		initiativeDice,
		qualities,
		infos,
		components: effects.map(({ c, node: n }) => ({
			id: c.id,
			name: c.name,
			category: textOf(n, 'category') ?? '',
			level: c.level
		})),
		source: d.source ?? textOf(node, 'source'),
		page: d.page ?? textOf(node, 'page')
	};
}

const LIMIT_ELEMENT: Record<string, string> = {
	physical: 'physicallimit',
	mental: 'mentallimit',
	social: 'sociallimit'
};

const el = (n: string, t?: string, c?: XmlNodeJson[]): XmlNodeJson => ({
	n,
	...(t !== undefined ? { t } : {}),
	...(c ? { c } : {})
});

/**
 * The bonus a drug grants once taken, with its qualities split out. Port of
 * DrugBonusCompiler.Compile (BuildCustomBonusNode, GetCatalogBonusNode, NormalizeBonusNode and
 * SplitQualityNodes).
 */
export function drugBonus(
	d: Drug,
	rules: RulesIndex
): { bonus?: XmlNodeJson; qualities: { name: string; rating: number; select?: string }[] } {
	const out: XmlNodeJson[] = [];
	const qualities: { name: string; rating: number; select?: string }[] = [];
	if (d.components.length) {
		const s = drugStats(d, rules);
		for (const [name, v] of Object.entries(s.attributes))
			if (v) out.push(el('specificattribute', undefined, [el('name', name), el('val', String(v))]));
		for (const [name, v] of Object.entries(s.limits)) {
			const tag = LIMIT_ELEMENT[name.toLowerCase()];
			if (v && tag) out.push(el(tag, String(v)));
		}
		if (s.initiative) out.push(el('initiative', String(s.initiative)));
		if (s.initiativeDice) out.push(el('initiativedice', String(s.initiativeDice)));
		for (const c of d.components) {
			const e = activeEffect(rules, c);
			if (!e) continue;
			for (const q of e.qualities) if (!qualities.some((x) => x.name === q.name)) qualities.push(q);
			out.push(...e.specificSkills);
		}
	} else {
		for (const c of childNode(catalogNode(rules, d), 'bonus')?.c ?? []) {
			const name = textOf(c, 'name') ?? '';
			switch (c.n.toLowerCase()) {
				case 'attribute':
					if (name)
						out.push(
							el('specificattribute', undefined, [
								el('name', name),
								el('val', textOf(c, 'value') ?? textOf(c, 'val') ?? '')
							])
						);
					break;
				case 'limit': {
					const tag = LIMIT_ELEMENT[name.toLowerCase()];
					if (tag) out.push(el(tag, textOf(c, 'value') ?? nodeText(c)));
					break;
				}
				case 'quality':
					qualities.push({
						name: nodeText(c).trim(),
						rating: int(c.a?.rating) || 1,
						...(c.a?.select ? { select: c.a.select } : {})
					});
					break;
				default:
					out.push(c);
			}
		}
	}
	return { bonus: out.length ? el('bonus', undefined, out) : undefined, qualities };
}

/**
 * Improvements of the drugs the character has taken. Port of Drug.GenerateImprovements and
 * AddDrugQualityImprovements.
 * CHUMMER: Chummer creates them disabled in a custom group named after the drug and the player
 * enables the group when a dose is taken; here the drug's active flag is that group's switch.
 */
export function drugImprovements(
	doc: Character,
	rules: RulesIndex,
	ctx: Pick<BonusInput, 'lookup' | 'flags'> & { improvements?: readonly Improvement[] }
): { improvements: Improvement[]; warnings: string[] } {
	const improvements: Improvement[] = [];
	const warnings: string[] = [];
	for (const d of doc.drugs) {
		if (!d.active) continue;
		const { bonus, qualities } = drugBonus(d, rules);
		if (bonus) {
			const r = createImprovements(bonus, {
				source: 'Drug',
				sourceName: d.id,
				rating: 1,
				friendlyName: d.name,
				forcedValue: '',
				lookup: ctx.lookup,
				flags: ctx.flags
			});
			// Port of ImprovementManager.ValueOf: DrugPositiveAttributeModifier improvements.
			const more = positiveBonus(ctx.improvements ?? [], drugCategory(d, catalogNode(rules, d)));
			for (const i of r.improvements)
				if (more && i.type === 'Attribute' && i.augmented > 0) i.augmented += more;
			improvements.push(...r.improvements);
			warnings.push(...r.warnings);
		}
		for (const q of qualities)
			improvements.push(
				improvement({
					type: 'SpecificQuality',
					source: 'Drug',
					sourceName: d.id,
					improvedName: q.name,
					uniqueName: q.name,
					target: q.select ?? '',
					rating: Math.max(1, q.rating)
				})
			);
	}
	return { improvements, warnings };
}

/** Grades a drug can be bought at (drugs.xml grades). */
export function drugGrades(rules: RulesIndex): string[] {
	return (rules.bundle.files['drugs.xml']?.grades ?? []).map((g) => g.name);
}

/**
 * Validate and add a drug: a catalog drug by name, or a custom drug from components. Port of
 * Drug.CreateFromCatalogAsync and the custom drug form (frmCreateCustomDrug).
 */
export function newDrug(
	rules: RulesIndex,
	cmd: {
		name: string;
		sourceId?: string;
		grade?: string;
		qty?: number;
		components?: { name: string; sourceId?: string; level?: number }[];
	},
	newId: () => string
): Drug {
	const grade = cmd.grade ?? 'Standard';
	if (!drugGrades(rules).includes(grade)) throw new DrugError(`${grade} is not a drug grade.`);
	const qty = cmd.qty ?? 1;
	if (!Number.isInteger(qty) || qty < 1 || qty > 10_000)
		throw new DrugError('Quantity must be a whole number from 1 to 10,000.');
	if (!cmd.components?.length) {
		const rec = rules.find('drug', cmd.sourceId ?? '', cmd.name);
		if (!rec) throw new DrugError(`${cmd.name} is not in the ruleset.`);
		return {
			id: newId(),
			sourceId: rec.id ?? '',
			name: rec.name,
			category: textOf(rec.node, 'category') ?? 'Drugs',
			source: rec.source,
			page: textOf(rec.node, 'page'),
			qty,
			grade,
			active: false,
			components: []
		};
	}
	const name = cmd.name.trim().slice(0, 100);
	if (!name) throw new DrugError('Give the drug a name.');
	const components: Component[] = [];
	const counts = new Map<string, number>();
	let foundations = 0;
	for (const c of cmd.components) {
		const rec = rules.find('drugComponent', c.sourceId ?? '', c.name);
		if (!rec) throw new DrugError(`${c.name} is not a drug component.`);
		const effects = componentEffects(rec.node);
		const level = c.level ?? 0;
		if (effects.length && !effects.some((e) => e.level === level))
			throw new DrugError(`${rec.name} has no level ${level}.`);
		const count = (counts.get(rec.name) ?? 0) + 1;
		counts.set(rec.name, count);
		// Port of DrugComponent.Limit: how many times a component may go in one drug.
		const limit = numberOf(rec.node, 'limit');
		if (limit && count > limit) throw new DrugError(`${rec.name} can go in a drug ${limit} times.`);
		if (textOf(rec.node, 'category') === 'Foundation') foundations++;
		components.push({
			id: newId(),
			sourceId: rec.id ?? '',
			name: rec.name,
			category: textOf(rec.node, 'category'),
			source: rec.source,
			page: textOf(rec.node, 'page'),
			level
		});
	}
	// CHUMMER: the custom drug form starts from a foundation; a drug has exactly one (Chrome Flesh p. 189).
	if (foundations !== 1) throw new DrugError('A custom drug needs exactly one foundation.');
	return {
		id: newId(),
		sourceId: '',
		name,
		category: 'Custom Drugs',
		qty,
		grade,
		active: false,
		components
	};
}

export function applyDrugCommand(doc: Character, cmd: DrugCommand): void {
	const d = doc.drugs.find((x) => x.id === cmd.id);
	if (!d) throw new DrugError('Unknown drug.');
	switch (cmd.type) {
		case 'useDose':
			if (d.qty < 1) throw new DrugError(`There is no ${d.name} left.`);
			d.qty -= 1;
			d.active = true;
			return;
		case 'setDrugActive':
			d.active = !!cmd.active;
			return;
	}
}

export interface DrugOptions {
	grades: string[];
	components: {
		id: string;
		name: string;
		category: string;
		levels: number[];
		cost: string;
		avail: string;
		/** How many times it may go in one drug; 0 for no limit. */
		limit: number;
	}[];
}

/** What the custom drug builder offers. Port of the lists in frmCreateCustomDrug. */
export function drugOptions(rules: RulesIndex): DrugOptions {
	return {
		grades: drugGrades(rules),
		components: (rules.bundle.files['drugcomponents.xml']?.drugcomponents ?? []).map((r) => ({
			id: r.id,
			name: r.name,
			category: textOf(r.node, 'category') ?? '',
			levels: componentEffects(r.node).map((e) => e.level),
			cost: textOf(r.node, 'cost') ?? '0',
			avail: textOf(r.node, 'availability') ?? '',
			limit: numberOf(r.node, 'limit')
		}))
	};
}
