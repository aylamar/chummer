// SPDX-License-Identifier: GPL-3.0-or-later
// Plain names for Chummer's internal improvement types, for the custom improvement form.

/** Names that the words of the type do not make clear. */
const NAMES: Record<string, string> = {
	Attributelevel: 'Attribute level',
	CMOverflow: 'Overflow damage boxes',
	CMSharedThresholdOffset: 'Boxes before the first wound penalty, on both monitors',
	CMThreshold: 'Boxes for each wound penalty',
	CMThresholdOffset: 'Boxes before the first wound penalty',
	ConditionMonitor: 'Damage boxes on both monitors',
	FreeSpellsATT: 'Free spells from an attribute',
	NuyenMaxBP: 'Most karma that can be spent on nuyen',
	PhysicalCM: 'Physical damage boxes',
	SpecialAttBurn: 'Magic or Resonance burnt',
	SpecialAttTotalBurnMultiplier: 'Multiplier for Magic or Resonance burnt',
	StunCM: 'Stun damage boxes'
};

const WORDS: Record<string, string> = {
	AI: 'A.I.',
	AP: 'AP',
	Att: 'attribute',
	CM: 'damage boxes',
	DV: 'damage',
	Ess: 'essence',
	ESS: 'essence',
	ESSto: 'essence to',
	Karma: 'karma',
	T100: '(hundredths)',
	MAG: 'Magic',
	RES: 'Resonance',
	DEP: 'Depth',
	BOD: 'Body',
	AGI: 'Agility',
	REA: 'Reaction',
	STR: 'Strength',
	CHA: 'Charisma',
	INT: 'Intuition',
	LOG: 'Logic',
	WIL: 'Willpower'
};

/** "WeaponCategoryDV" as "Weapon category damage". */
export function improvementName(type: string): string {
	if (NAMES[type]) return NAMES[type];
	const words = type.match(/T100|ESSto|[A-Z]+(?![a-z])|[A-Z][a-z]+/g) ?? [type];
	const text = words.map((w) => WORDS[w] ?? w.toLowerCase()).join(' ');
	return text[0].toUpperCase() + text.slice(1);
}

/** The bonuses most often wanted, offered before anything is typed. */
export const COMMON_IMPROVEMENTS: readonly string[] = [
	'Attribute',
	'Skill',
	'Armor',
	'Initiative',
	'InitiativeDice',
	'PhysicalLimit',
	'MentalLimit',
	'SocialLimit',
	'PhysicalCM',
	'StunCM'
];

/** Types whose plain or internal name holds every word of the query; the common ones for none. */
export function findImprovements(types: readonly string[], query: string): string[] {
	const words = query.toLowerCase().split(/\s+/).filter(Boolean);
	if (!words.length) return types.filter((t) => COMMON_IMPROVEMENTS.includes(t));
	return types.filter((t) => {
		const text = `${improvementName(t)} ${t}`.toLowerCase();
		return t !== 'None' && words.every((w) => text.includes(w));
	});
}

/** What to write in the field that says what the bonus applies to. */
export function targetHint(type: string): string {
	if (/^(Attribute|Attributelevel|AttributeMaxClamp|ReplaceAttribute)$/.test(type))
		return 'Attribute, e.g. BOD';
	if (/^SkillGroup/.test(type)) return 'Skill group';
	if (/^SkillCategory/.test(type)) return 'Skill category';
	if (/^Skill/.test(type)) return 'Skill, e.g. Pistols';
	if (/^WeaponCategory/.test(type)) return 'Weapon category';
	return 'Applies to (if needed)';
}
