// SPDX-License-Identifier: GPL-3.0-or-later
// Dice that something outside the character's own items takes off a kind of test, such as withdrawal
// from a drug. Chummer has nothing like it, so it knows none of these: the caller passes them in.
import type { PoolPart } from './formulas.ts';

export interface TestPenalty {
	/** What it is from, such as "Cram withdrawal". */
	label: string;
	kind: 'Physical' | 'Mental' | 'Social' | 'Healing';
	/** Below 0. */
	value: number;
}

const KIND: Record<string, TestPenalty['kind']> = {
	...{ BOD: 'Physical', AGI: 'Physical', REA: 'Physical', STR: 'Physical' },
	...{ CHA: 'Mental', INT: 'Mental', LOG: 'Mental', WIL: 'Mental' }
};

/**
 * What a test with an attribute loses, one line for each penalty. The attribute says whether the test
 * is Physical or Mental; one with Magic, Resonance or Edge is neither. A Social Test uses a Social
 * skill, so it can also be a Mental one. Healing Tests use no skill: see healingParts.
 */
export function penaltyParts(
	penalties: readonly TestPenalty[] | undefined,
	attribute: string,
	category?: string
): PoolPart[] {
	return (penalties ?? [])
		.filter((p) =>
			p.kind === 'Social' ? category === 'Social Active' : p.kind === KIND[attribute]
		)
		.map(({ label, value }) => ({ label, value }));
}

/** What the tests to recover from damage by resting lose. */
export const healingParts = (penalties: readonly TestPenalty[]): PoolPart[] =>
	penalties.filter((p) => p.kind === 'Healing').map(({ label, value }) => ({ label, value }));

export const penaltySum = (parts: readonly PoolPart[]) => parts.reduce((n, p) => n + p.value, 0);
