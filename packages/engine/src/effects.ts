// SPDX-License-Identifier: GPL-3.0-or-later
// Custom improvements, custom limit modifiers and sustained spells: things a player adds by hand.
import { LIMITS, SUSTAINED_KINDS, type Character } from './character.ts';
import { improvement, type Improvement } from './improvement.ts';
import { IMPROVEMENT_TYPES, type ImprovementType } from './improvement-types.ts';

export class EffectError extends Error {}

export interface CustomImprovementInput {
	name: string;
	type: string;
	improvedName?: string;
	value?: number;
	min?: number;
	max?: number;
	augmented?: number;
	augmentedMax?: number;
	rating?: number;
	uniqueName?: string;
	condition?: string;
	group?: string;
	enabled?: boolean;
	notes?: string;
}

export type EffectCommand =
	| { type: 'addCustomImprovement'; improvement: CustomImprovementInput }
	| { type: 'updateCustomImprovement'; id: string; improvement: Partial<CustomImprovementInput> }
	| { type: 'removeCustomImprovement'; id: string }
	| {
			type: 'addLimitModifier';
			name: string;
			limit: string;
			bonus: number;
			condition?: string;
	  }
	| { type: 'removeLimitModifier'; id: string }
	| {
			type: 'sustain';
			kind: string;
			objectId: string;
			force?: number;
			netHits?: number;
			self?: boolean;
	  }
	| { type: 'updateSustained'; id: string; force?: number; netHits?: number; self?: boolean }
	| { type: 'dropSustained'; id: string };

const text = (v: unknown, what: string, max = 200): string => {
	if (v === undefined || v === null) return '';
	if (typeof v !== 'string') throw new EffectError(`${what} must be text.`);
	return v.slice(0, max);
};
const whole = (v: unknown, what: string, min: number, max: number): number => {
	const n = Number(v);
	if (!Number.isInteger(n) || n < min || n > max)
		throw new EffectError(`${what} must be a whole number from ${min} to ${max}.`);
	return n;
};
const decimal = (v: unknown, what: string): number => {
	const n = Number(v);
	if (!Number.isFinite(n) || Math.abs(n) > 1_000_000)
		throw new EffectError(`${what} must be a number.`);
	return n;
};

/** Improvement types a custom improvement can use: any Chummer type the engine knows. */
export const CUSTOM_IMPROVEMENT_TYPES: readonly ImprovementType[] = IMPROVEMENT_TYPES;

function customFields(input: Partial<CustomImprovementInput>) {
	const out: Partial<Character['customImprovements'][number]> = {};
	if (input.name !== undefined) out.name = text(input.name, 'Name');
	if (input.type !== undefined) {
		if (!(CUSTOM_IMPROVEMENT_TYPES as readonly string[]).includes(input.type))
			throw new EffectError(`${String(input.type)} is not an improvement type.`);
		out.type = input.type;
	}
	if (input.improvedName !== undefined)
		out.improvedName = text(input.improvedName, 'Improved name');
	if (input.value !== undefined) out.value = decimal(input.value, 'Value');
	if (input.min !== undefined) out.min = whole(input.min, 'Minimum', -100, 100);
	if (input.max !== undefined) out.max = whole(input.max, 'Maximum', -100, 100);
	if (input.augmented !== undefined) out.augmented = decimal(input.augmented, 'Augmented');
	if (input.augmentedMax !== undefined)
		out.augmentedMax = whole(input.augmentedMax, 'Augmented maximum', -100, 100);
	if (input.rating !== undefined) out.rating = whole(input.rating, 'Rating', 0, 100);
	if (input.uniqueName !== undefined)
		out.uniqueName = text(input.uniqueName, 'Unique name') || undefined;
	if (input.condition !== undefined)
		out.condition = text(input.condition, 'Condition') || undefined;
	if (input.group !== undefined) out.group = text(input.group, 'Group') || undefined;
	if (input.enabled !== undefined) out.enabled = !!input.enabled;
	if (input.notes !== undefined) out.notes = text(input.notes, 'Notes', 2000) || undefined;
	return out;
}

/** Apply a custom-effect command. Port of Chummer's custom improvement and limit modifier forms. */
export function applyEffectCommand(
	doc: Character,
	cmd: EffectCommand,
	ctx: { newId: () => string }
): void {
	switch (cmd.type) {
		case 'addCustomImprovement': {
			const fields = customFields(cmd.improvement ?? {});
			if (!fields.type) throw new EffectError('Pick an improvement type.');
			doc.customImprovements.push({
				id: ctx.newId(),
				type: fields.type,
				improvedName: '',
				value: 0,
				min: 0,
				max: 0,
				augmented: 0,
				augmentedMax: 0,
				rating: 1,
				name: '',
				enabled: true,
				...fields
			});
			return;
		}
		case 'updateCustomImprovement': {
			const c = doc.customImprovements.find((x) => x.id === cmd.id);
			if (!c) throw new EffectError('Unknown improvement.');
			Object.assign(c, customFields(cmd.improvement ?? {}));
			return;
		}
		case 'removeCustomImprovement':
			doc.customImprovements = doc.customImprovements.filter((x) => x.id !== cmd.id);
			return;
		case 'addLimitModifier': {
			if (!(LIMITS as readonly string[]).includes(cmd.limit))
				throw new EffectError(`${String(cmd.limit)} is not a limit.`);
			const name = text(cmd.name, 'Name').trim();
			if (!name) throw new EffectError('Give the limit modifier a name.');
			doc.limitModifiers.push({
				id: ctx.newId(),
				name,
				limit: cmd.limit as (typeof LIMITS)[number],
				bonus: whole(cmd.bonus, 'Bonus', -20, 20),
				condition: text(cmd.condition, 'Condition')
			});
			return;
		}
		case 'removeLimitModifier':
			doc.limitModifiers = doc.limitModifiers.filter((x) => x.id !== cmd.id);
			return;
		case 'sustain': {
			if (!(SUSTAINED_KINDS as readonly string[]).includes(cmd.kind))
				throw new EffectError(`${String(cmd.kind)} can't be sustained.`);
			const kind = cmd.kind as (typeof SUSTAINED_KINDS)[number];
			const list =
				kind === 'Spell'
					? doc.spells
					: kind === 'ComplexForm'
						? doc.complexForms
						: doc.critterPowers;
			if (!list.some((x) => x.id === cmd.objectId))
				throw new EffectError('Pick something the character has to sustain.');
			doc.sustained.push({
				id: ctx.newId(),
				kind,
				objectId: cmd.objectId,
				force: whole(cmd.force ?? 1, 'Force', 1, 30),
				netHits: whole(cmd.netHits ?? 0, 'Net hits', 0, 50),
				// Port of SustainedObject: critter powers are never self-sustained.
				self: kind === 'CritterPower' ? false : cmd.self !== false
			});
			return;
		}
		case 'updateSustained': {
			const s = doc.sustained.find((x) => x.id === cmd.id);
			if (!s) throw new EffectError('Unknown sustained object.');
			if (cmd.force !== undefined) s.force = whole(cmd.force, 'Force', 1, 30);
			if (cmd.netHits !== undefined) s.netHits = whole(cmd.netHits, 'Net hits', 0, 50);
			if (cmd.self !== undefined) s.self = s.kind !== 'CritterPower' && !!cmd.self;
			return;
		}
		case 'dropSustained':
			doc.sustained = doc.sustained.filter((x) => x.id !== cmd.id);
			return;
	}
}

/** The enabled custom improvements as improvements (ImprovementSource.Custom). */
export function customImprovements(doc: Character): Improvement[] {
	return doc.customImprovements
		.filter((c) => c.enabled)
		.map((c) =>
			improvement({
				type: c.type as ImprovementType,
				source: 'Custom',
				sourceName: c.id,
				improvedName: c.improvedName,
				value: c.value,
				min: c.min,
				max: c.max,
				augmented: c.augmented,
				augmentedMax: c.augmentedMax,
				rating: c.rating,
				uniqueName: c.uniqueName,
				condition: c.condition,
				custom: true,
				customName: c.name,
				customGroup: c.group,
				notes: c.notes
			})
		);
}

/**
 * Port of Character.cs: RefreshSustainingPenaltiesAsync: each self-sustained spell or complex form
 * costs DicePenaltySustaining dice, except the ones PenaltyFreeSustain improvements cover (each
 * covers up to its value in Force, rating times), matched from the weakest bonus up to the
 * strongest objects it can hold.
 */
export function sustainingPenalty(
	sustained: readonly Character['sustained'][number][],
	improvements: readonly Improvement[],
	dicePenalty: number
): number {
	let left = sustained.filter((s) => s.kind !== 'CritterPower' && s.self);
	const free = new Map<number, number>();
	for (const i of improvements)
		if (i.type === 'PenaltyFreeSustain' && i.enabled)
			free.set(i.value, (free.get(i.value) ?? 0) + i.rating);
	for (const [force, count] of [...free].sort((a, b) => a[0] - b[0])) {
		const max = Math.round(force);
		const covered = left
			.filter((s) => s.force <= max)
			.sort((a, b) => b.force - a.force)
			.slice(0, count);
		left = left.filter((s) => !covered.includes(s));
		if (!left.length) break;
	}
	// CHUMMER: Chummer saves Psyche as active (Character.PsycheActive) but no calculation reads it,
	// so it changes no penalty here either.
	return left.length ? left.length * -dicePenalty : 0;
}
