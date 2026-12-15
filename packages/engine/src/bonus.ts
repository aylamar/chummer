// SPDX-License-Identifier: GPL-3.0-or-later
// Turning <bonus> blocks into improvements.
// Port of Chummer/Backend/Static/Managers/ImprovementManager.cs: CreateImprovementsCoreAsync and
// ProcessBonus, and of the handler methods in Chummer/Backend/Improvements/AddImprovementCollection.cs.
import type { XmlNodeJson } from '@chummer/data';
import {
	evaluate,
	needsEvaluation,
	processFixedValues,
	standardRound,
	type Scope
} from '@chummer/expr';
import { improvement, type Improvement } from './improvement.ts';
import type { ImprovementSource, ImprovementType } from './improvement-types.ts';

/** Reads character values for expressions such as "{BOD} * 2". */
export type AttributeResolver = (name: string) => number | undefined;

export interface BonusInput {
	source: ImprovementSource;
	/** Instance id of the item granting the bonus. */
	sourceName: string;
	/** Item rating; "Rating" in values is replaced with it. */
	rating: number;
	/** Display name of the item, for warnings. */
	friendlyName?: string;
	/**
	 * The choice stored on the item (its "extra"). Chummer passes it as the forced value when it
	 * recreates improvements, which answers every select prompt in the bonus.
	 */
	forcedValue?: string;
	/** Character values for expressions. */
	attributes?: AttributeResolver;
	/** Find a data record by name or id, e.g. lookup('powers.xml', 'Combat Sense'). */
	lookup?: (file: string, nameOrId: string) => XmlNodeJson | undefined;
	/** Character switches some handlers check. Missing switches count as on. */
	flags?: {
		adept?: boolean;
		magician?: boolean;
		technomancer?: boolean;
		mag?: boolean;
		res?: boolean;
	};
}

export interface BonusResult {
	improvements: Improvement[];
	/** The value chosen by the bonus's select prompts (Chummer's SelectedValue), stored as extra. */
	selectedValue: string;
	warnings: string[];
}

/** What a handler sees. Mirrors the fields of AddImprovementCollection. */
export class BonusContext {
	readonly improvements: Improvement[] = [];
	readonly warnings: string[] = [];
	selectedValue = '';
	forcedValue: string;
	limitSelection = '';
	private pendingForced: string[] | null = null;

	constructor(
		readonly input: BonusInput,
		/** The bonus block's unique attribute, applied to improvements by default. */
		readonly unique: string
	) {
		this.forcedValue = input.forcedValue ?? '';
	}

	get source(): ImprovementSource {
		return this.input.source;
	}
	get sourceName(): string {
		return this.input.sourceName;
	}
	get rating(): number {
		return this.input.rating;
	}

	/** Port of AddImprovementCollection.CreateImprovement. */
	add(
		type: ImprovementType,
		improvedName = '',
		fields: Partial<Omit<Improvement, 'type' | 'improvedName'>> = {}
	): Improvement {
		const i = improvement({
			type,
			improvedName,
			source: this.source,
			sourceName: this.sourceName,
			...(this.unique ? { uniqueName: this.unique } : {}),
			...fields
		});
		if (!i.uniqueName) delete i.uniqueName;
		this.improvements.push(i);
		return i;
	}

	/** Record a chosen value: Chummer appends each selection to SelectedValue. */
	select(value: string): void {
		this.selectedValue = this.selectedValue ? `${this.selectedValue}, ${value}` : value;
	}

	/**
	 * The answer to a select prompt: the forced value (the stored choice). Port of
	 * AddImprovementCollection.TakeNextForcedValue for bonuses that ask more than once.
	 */
	nextForcedValue(): string {
		if (this.pendingForced === null)
			this.pendingForced = this.forcedValue
				.split(',')
				.map((s) => s.trim())
				.filter(Boolean);
		return this.pendingForced.shift() ?? '';
	}

	warn(message: string): void {
		this.warnings.push(message);
	}

	int(expr: string | undefined): number {
		return valueToInt(expr, this.rating, this.input.attributes);
	}
	dec(expr: string | undefined): number {
		return valueToDec(expr, this.rating, this.input.attributes);
	}
}

export type BonusHandler = (node: XmlNodeJson, ctx: BonusContext) => void;

const handlers = new Map<string, BonusHandler>();

/** Register a handler for a bonus element (by lower-case element name). */
export function registerHandler(name: string, handler: BonusHandler): void {
	handlers.set(name.toLowerCase(), handler);
}
export const hasHandler = (name: string): boolean => handlers.has(name.toLowerCase());
export const handlerNames = (): string[] => [...handlers.keys()].sort();

function scopeFor(rating: number, attributes?: AttributeResolver): Scope {
	return (name: string) => (name === 'Rating' ? rating : attributes?.(name));
}

function prepare(expr: string, rating: number): string {
	return processFixedValues(expr, rating)
		.replaceAll('{Rating}', String(rating))
		.replaceAll('Rating', String(rating));
}

/** Port of ImprovementManager.ValueToDec. */
export function valueToDec(
	expr: string | undefined,
	rating: number,
	attributes?: AttributeResolver
): number {
	if (!expr) return 0;
	const s = prepare(expr, rating);
	if (!needsEvaluation(s)) {
		const n = Number(s);
		return Number.isFinite(n) ? n : 0;
	}
	try {
		return evaluate(s, scopeFor(rating, attributes));
	} catch {
		return 0;
	}
}

/** Port of ImprovementManager.ValueToInt: evaluates, then StandardRound. */
export const valueToInt = (
	expr: string | undefined,
	rating: number,
	attributes?: AttributeResolver
): number => standardRound(valueToDec(expr, rating, attributes));

/** Elements that are not bonuses but sit inside bonus blocks. */
const IGNORED = new Set(['selecttext', '#comment']);

/**
 * Create the improvements for a bonus block.
 * Port of ImprovementManager.CreateImprovementsCoreAsync (without the UI prompts: every select is
 * answered by `forcedValue`, as Chummer does when it re-applies an item's bonus).
 */
export function createImprovements(bonus: XmlNodeJson | undefined, input: BonusInput): BonusResult {
	const ctx = new BonusContext(input, bonus?.a?.unique ?? '');
	if (!bonus?.c?.length) return { improvements: [], selectedValue: '', warnings: [] };

	if (bonus.c.some((c) => c.n === 'selecttext')) {
		// CHUMMER: the forced value (the item's extra) is the text; without one Chummer asks the user.
		const text = ctx.forcedValue;
		ctx.selectedValue = text;
		ctx.add('Text', text);
	}
	for (const node of bonus.c) {
		if (IGNORED.has(node.n)) continue;
		const handler = handlers.get(node.n.toLowerCase());
		if (handler) handler(node, ctx);
		else if (node.c?.length || node.t)
			ctx.warn(`Unknown bonus <${node.n}> on ${input.friendlyName ?? input.sourceName}`);
	}
	return {
		improvements: ctx.improvements,
		selectedValue: ctx.selectedValue,
		warnings: ctx.warnings
	};
}

// Shared node helpers for handlers.
export const childOf = (n: XmlNodeJson, name: string): XmlNodeJson | undefined =>
	n.c?.find((c) => c.n === name);
export const childrenOf = (n: XmlNodeJson, name: string): XmlNodeJson[] =>
	n.c?.filter((c) => c.n === name) ?? [];
export const textIn = (n: XmlNodeJson | undefined, name: string): string | undefined =>
	n ? childOf(n, name)?.t : undefined;
/** Inner text: own text, or the concatenated text of children (XmlNode.InnerText). */
export function innerText(n: XmlNodeJson | undefined): string {
	if (!n) return '';
	if (!n.c?.length) return n.t ?? '';
	return (n.t ?? '') + n.c.map(innerText).join('');
}
