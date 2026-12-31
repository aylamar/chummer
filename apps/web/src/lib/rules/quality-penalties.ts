// SPDX-License-Identifier: GPL-3.0-or-later
// Qualities that cost dice only in some situations. Chummer's data has no bonus for them, so they go
// by name, with the numbers of the core rulebook (SR5 p. 78 to 87). Only the player knows when they
// count, so the dice roller offers them switched off.
import { ATTRIBUTE_TITLES, type SheetQuality } from '@chummer/engine';
import type { RollRequest } from '#lib/components/sheet/dice-context.ts';
import type { Preset } from './attack.ts';

type Quality = Pick<SheetQuality, 'name' | 'extra' | 'suppressedBy'>;

/** The tests of a quality that costs dice. */
type Tests = 'all' | 'Physical' | 'Agility' | 'Social' | 'resisting damage' | 'active';
type Penalty = Pick<Preset, 'name' | 'dice'> & { on: Tests };

/** Dice off tests while the symptoms last, and off resisting an attack with the allergen (p. 78). */
const ALLERGY: Record<string, { dice: number; on: Tests; resist: number }> = {
	Mild: { dice: -2, on: 'Physical', resist: -1 },
	Moderate: { dice: -4, on: 'Physical', resist: -2 },
	Severe: { dice: -4, on: 'all', resist: -3 },
	Extreme: { dice: -6, on: 'all', resist: -4 }
};
/** Two dice for each level (p. 82). */
const PREJUDICE: Record<string, number> = { Biased: 1, Outspoken: 2, Radical: 3 };

const inUse = (qualities: readonly Quality[]) => qualities.filter((q) => !q.suppressedBy);

function penaltiesOf({ name, extra }: Quality): Penalty[] {
	const to = extra ? ` (${extra})` : '';
	const [, kind, degree = ''] = /^(Allergy|Prejudiced) \(\w+, (\w+)\)$/.exec(name) ?? [];
	const allergy = kind === 'Allergy' && ALLERGY[degree];
	if (allergy)
		return [
			{ name: `Allergic reaction${to}`, dice: allergy.dice, on: allergy.on },
			{ name: `Hit by your allergen${to}`, dice: allergy.resist, on: 'resisting damage' }
		];
	if (kind === 'Prejudiced' && PREJUDICE[degree])
		// Not just "Prejudiced", which is what the other side can be.
		return [{ name: `Your prejudice${to}`, dice: -2 * PREJUDICE[degree], on: 'Social' }];
	if (name === 'Simsense Vertigo')
		return [{ name: 'Simsense Vertigo (AR, VR, smartlink)', dice: -2, on: 'active' }];
	if (name === 'Unsteady Hands') return [{ name, dice: -2, on: 'Agility' }];
	return [];
}

const ABBREVS = new Map(
	Object.entries(ATTRIBUTE_TITLES).flatMap(([abbrev, title]): [string, string][] => [
		[abbrev, abbrev],
		[title, abbrev]
	])
);
const PHYSICAL = ['BOD', 'AGI', 'REA', 'STR'];

/** The attributes a test uses, as far as its parts say. */
function attributesOf(r: RollRequest): string[] {
	const labels = [r.label, ...(r.parts ?? []).map((p) => p.label)];
	const found = labels.flatMap((l) => l.split(' + ')).flatMap((l) => ABBREVS.get(l) ?? []);
	// A weapon names only its skill. The combat skills all go with Agility.
	return !found.length && r.attack && r.attack.type !== 'Spell' ? ['AGI'] : found;
}

/** Whether a penalty can count for the test. One that says nothing about itself can be any. */
function fits(on: Tests, r: RollRequest): boolean {
	const attributes = attributesOf(r);
	const unknown = !attributes.length;
	switch (on) {
		case 'all':
			return true;
		case 'Physical':
			return unknown || attributes.some((a) => PHYSICAL.includes(a));
		case 'Agility':
			return unknown || attributes.includes('AGI');
		case 'Social':
			return r.limit === 'Social' || (unknown && !r.attack);
		case 'resisting damage':
			return !!r.incoming;
		case 'active':
			return !r.incoming && !r.resist;
	}
}

const freezes = (q: Quality) => q.name === 'Combat Paralysis';

/** Combat Paralysis halves the first Initiative Score of a fight (SR5 p. 80). */
export const halvesFirst = (qualities: readonly Quality[]) => inUse(qualities).some(freezes);

/** The qualities that matter to withQualities. */
export const situational = (qualities: readonly Quality[]): Quality[] =>
	inUse(qualities)
		.filter((q) => freezes(q) || penaltiesOf(q).length)
		.map(({ name, extra }) => ({ name, extra }));

/** A roll of the character with what their qualities may do to it. */
export function withQualities(r: RollRequest, qualities: readonly Quality[]): RollRequest {
	// A spirit rolls its own dice, and so does the Pilot of a drone.
	if (r.notOwn || r.parts?.[0]?.label === 'Pilot') return r;
	const paralysis = halvesFirst(qualities);
	if (r.initiative !== undefined) return paralysis ? { ...r, halves: 'Combat Paralysis' } : r;
	const own = new Map<string, Preset>();
	for (const { on, ...p } of inUse(qualities).flatMap(penaltiesOf))
		// Names tell presets apart, so of two that read the same the worse one stays.
		if (fits(on, r) && p.dice < (own.get(p.name)?.dice ?? 0)) own.set(p.name, p);
	const note =
		paralysis && r.label === 'Composure'
			? 'Combat Paralysis: the threshold is 1 higher under fire (SR5 p. 80).'
			: '';
	return {
		...r,
		...(own.size ? { presets: [...own.values(), ...(r.presets ?? [])] } : {}),
		...(note ? { note: [r.note, note].filter(Boolean).join(' ') } : {})
	};
}
