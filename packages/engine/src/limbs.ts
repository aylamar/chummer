// SPDX-License-Identifier: GPL-3.0-or-later
// Cyberlimb attribute values. Port of Chummer/Backend/Equipment/Cyberware.cs:
// GetAttributeBaseValue, GetAttributeValue and GetAttributeTotalValue, and of the limb loop in
// Attribute.Core.cs: CalculatedTotalValueCore.

/** What the limb code needs to know about one piece of cyberware. */
export interface LimbWare {
	name: string;
	category: string;
	/** limbslot from the data: arm, leg, torso, skull, hand, foot... Empty for non-limbs. */
	limbSlot: string;
	limbSlotCount: number;
	/** Takes the average of its children (e.g. a cyber torso holding limbs). */
	inheritAttributes: boolean;
	/** Plugs into a modular mount (e.g. a modular limb that is not connected). */
	plugsIntoModularMount?: string;
	rating: number;
	/** Base STR and AGI of a limb: 3 unless the data says otherwise. */
	minStrength?: number;
	minAgility?: number;
	children: LimbWare[];
}

export interface LimbContext {
	/** Character setting LimbCount (6 by default) plus AddLimb improvements. */
	maxLimbs: number;
	/** Limb slots that do not count, from the ExcludeLimbSlot setting. */
	excludeLimbSlots?: readonly string[];
	/** CyberlimbAttributeBonusCap setting (4 by default). */
	bonusCap?: number;
	/** Redliner bonus plus CyberlimbAttributeBonus improvements for the attribute. */
	bonus?: number;
	/** The attribute's TotalMaximum and TotalAugmentedMaximum. */
	totalMaximum: number;
	totalAugmentedMaximum: number;
}

const CUSTOMIZATION: Record<string, string[]> = {
	AGI: ['Customized Agility', 'Cyberlimb Customization, Agility (2050)'],
	STR: ['Customized Strength', 'Cyberlimb Customization, Strength (2050)']
};
const ENHANCEMENT: Record<string, string[]> = {
	AGI: ['Enhanced Agility', 'Cyberlimb Augmentation, Agility (2050)'],
	STR: ['Enhanced Strength', 'Cyberlimb Augmentation, Strength (2050)']
};

export const isLimb = (w: LimbWare): boolean =>
	!!w.limbSlot.trim() || (w.inheritAttributes && w.children.some(isLimb));

/** Port of Cyberware.GetAttributeTotalValue. */
export function limbAttributeTotal(w: LimbWare, abbrev: 'AGI' | 'STR', ctx: LimbContext): number {
	if (w.inheritAttributes) {
		let total = 0;
		let n = 0;
		for (const c of w.children) {
			const v = limbAttributeTotal(c, abbrev, ctx);
			if (v <= 0) continue;
			n++;
			total += v;
		}
		return Math.trunc(total / Math.max(n, 1));
	}
	if (w.category !== 'Cyberlimb' && !isLimb(w)) return 0;
	const bestRating = (names: string[]) => {
		const found = w.children.filter((c) => names.includes(c.name));
		return found.length ? Math.max(...found.map((c) => c.rating)) : undefined;
	};
	let bonus = bestRating(ENHANCEMENT[abbrev]!) ?? 0;
	bonus += ctx.bonus ?? 0;
	bonus = Math.min(bonus, ctx.bonusCap ?? 4);
	// Port of GetAttributeValue: customization replaces the base value.
	const base = abbrev === 'STR' ? (w.minStrength ?? 3) : (w.minAgility ?? 3);
	const value = Math.min(bestRating(CUSTOMIZATION[abbrev]!) ?? base, ctx.totalMaximum);
	return Math.min(value + bonus, ctx.totalAugmentedMaximum);
}

/** Replaced limbs and the sum of their attribute, for computeAttribute's cyberlimbs input. */
export function cyberlimbTotals(
	ware: readonly LimbWare[],
	abbrev: 'AGI' | 'STR',
	ctx: LimbContext
): { count: number; total: number; maxLimbs: number } {
	let count = 0;
	let total = 0;
	const walk = (list: readonly LimbWare[], top: boolean) => {
		for (const w of list) {
			// Port of Cyberware.IsModularCurrentlyEquipped: modular ware at the top level is not
			// plugged into anything, so it does not count.
			if (top && w.plugsIntoModularMount) continue;
			if (isLimb(w)) {
				// CHUMMER: ExcludeLimbSlot is one string, tested with string.Contains.
				if (w.limbSlot && ctx.excludeLimbSlots?.some((e) => e.includes(w.limbSlot))) continue;
				count += w.limbSlotCount;
				total += limbAttributeTotal(w, abbrev, ctx) * w.limbSlotCount;
			} else walk(w.children, false);
		}
	};
	walk(ware, true);
	return { count, total, maxLimbs: ctx.maxLimbs };
}
