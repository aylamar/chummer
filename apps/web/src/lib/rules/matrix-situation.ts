// SPDX-License-Identifier: GPL-3.0-or-later
// What the situation adds to or takes off every Matrix action (SR5 p. 230 to 235). Chummer has no
// Matrix rolls, so these are from the core rulebook.
import type { MatrixAction, MatrixDefense, MatrixPlay, PoolPart } from '@chummer/engine';
import type { RollRequest } from '#lib/components/sheet/dice-context.ts';

export const MATRIX_MODIFIERS = [
	{ name: 'Hot sim', dice: 2 },
	{ name: 'Running silent', dice: -2 },
	{ name: 'Public grid', dice: -2 },
	// SR5 p. 233.
	{ name: 'Target on another grid', dice: -2 }
] as const;
export type MatrixModifierName = (typeof MATRIX_MODIFIERS)[number]['name'];

export interface MatrixSituation {
	on: MatrixModifierName[];
	/** What is left of the noise after noise reduction, except that of a running Signal Scrub. */
	noise: number;
	/** Full Matrix Defense counts for the defense tests. */
	fullDefense: boolean;
}

/** What the situation does to an action. `reduction` is what a running program takes off the noise. */
export const situationParts = (s: MatrixSituation, reduction = 0): PoolPart[] => [
	...MATRIX_MODIFIERS.filter((m) => s.on.includes(m.name)).map((m) => ({
		label: m.name,
		value: m.dice
	})),
	...(s.noise > reduction ? [{ label: 'Noise', value: reduction - s.noise }] : [])
];

const total = (parts: PoolPart[]) =>
	Math.max(
		0,
		parts.reduce((n, p) => n + p.value, 0)
	);

/** What opens the dice roller for an action, with `extra` such as a specialization. */
export function actionRequest(
	a: MatrixAction,
	s: MatrixSituation,
	extra?: { name: string; dice: number },
	reduction = 0
): RollRequest {
	const parts = [
		...a.parts,
		...situationParts(s, reduction),
		...(extra ? [{ label: extra.name, value: extra.dice }] : [])
	];
	return {
		dice: total(parts),
		label: extra ? `${a.name} (${extra.name})` : a.name,
		parts,
		...(a.limit ? { limit: { name: a.limit.name, value: a.limit.value } } : {}),
		...(a.threshold ? { threshold: a.threshold } : {}),
		...(a.opposed ? { note: `Against ${a.opposed}.` } : {})
	};
}

export function defenseRequest(
	d: MatrixDefense,
	s: MatrixSituation,
	full: { dice: number } | undefined
): RollRequest {
	const parts = [
		...d.parts,
		...(full && s.fullDefense ? [{ label: 'Full Matrix Defense', value: full.dice }] : [])
	];
	return { dice: total(parts), label: `Matrix defense: ${d.name}`, parts };
}

/** Resist damage taken in the Matrix. */
export const resistRequest = (r: MatrixPlay['resist'][number]): RollRequest => ({
	dice: r.pool,
	label: `Resist ${r.name.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}`,
	parts: r.parts,
	note: `Each hit takes 1 off the damage. ${r.note}`
});
