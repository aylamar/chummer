// SPDX-License-Identifier: GPL-3.0-or-later
// The quality Creature of Comfort (Run Faster p. 153): each Lifestyle category that the character
// stays below the one it is used to costs a die on Social and Healing Tests. It does not add up day
// by day: the book's example is -3 for High in Squatter. Chummer has the quality without an effect,
// so this is not a port, and the player says where the character is staying.
import type { Character } from './character.ts';
import type { TestPenalty } from './test-penalties.ts';

/** Chummer's names for the Lifestyle categories, from the bottom up. */
const LADDER = ['Street', 'Squatter', 'Low', 'Medium', 'High', 'Luxury'];

export interface Comfort {
	/** The lifestyle the character is used to. */
	needs: string;
	/** Where it is staying instead; null while it has what it needs. */
	stayingAt: string | null;
	/** The lifestyles below the one it needs, the best first. */
	choices: string[];
	/** The one it is most likely to be staying at: its own best, or else the next one down. */
	likely: string;
}

/** Null without the quality. */
export function comfortOf(
	doc: Pick<Character, 'qualities' | 'lifestyles' | 'stayingAt'>
): Comfort | null {
	const level = doc.qualities
		.map((q) => /^Creature of Comfort \((Middle|High|Luxury)\)$/.exec(q.name)?.[1])
		.find((l) => l !== undefined);
	if (!level) return null;
	// The book and the quality say Middle, the lifestyle is called Medium.
	const needs = level === 'Middle' ? 'Medium' : level;
	const choices = LADDER.slice(0, LADDER.indexOf(needs)).reverse();
	const own = new Set(doc.lifestyles.map((l) => l.baseLifestyle || l.name));
	return {
		needs,
		stayingAt: choices.find((c) => c === doc.stayingAt) ?? null,
		choices,
		likely: choices.find((c) => own.has(c)) ?? choices[0]!
	};
}

/** The dice lost to staying below the lifestyle that a Creature of Comfort needs. */
export function comfortPenalties(doc: Parameters<typeof comfortOf>[0]): TestPenalty[] {
	const c = comfortOf(doc);
	if (!c?.stayingAt) return [];
	const value = -(c.choices.indexOf(c.stayingAt) + 1);
	const label = `Creature of Comfort in ${c.stayingAt}`;
	return (['Social', 'Healing'] as const).map((kind) => ({ label, kind, value }));
}

/** Say where the character stays; null when it has the lifestyle it needs again. */
export interface ComfortCommand {
	type: 'stayAt';
	lifestyle: string | null;
}

/** Returns what is wrong with the command, if anything. */
export function applyComfortCommand(doc: Character, cmd: ComfortCommand): string | undefined {
	if (cmd.lifestyle === null) {
		doc.stayingAt = undefined;
		return undefined;
	}
	const c = comfortOf(doc);
	if (!c) return 'Only a Creature of Comfort minds where it stays.';
	if (!c.choices.includes(cmd.lifestyle)) return `Pick a lifestyle below ${c.needs}.`;
	doc.stayingAt = cmd.lifestyle;
	return undefined;
}
