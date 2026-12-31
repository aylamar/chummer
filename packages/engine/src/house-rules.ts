// SPDX-License-Identifier: GPL-3.0-or-later
// House rules: a character's own changes to the gameplay option it was built with. Chummer keeps
// these as a custom CharacterSettings file (Port of Chummer/Backend/Static/CharacterSettings.cs,
// edited in Chummer's EditCharacterSettings form); here they live on the character document as
// overrides of single settings, so the stock option stays shared and the changes travel with the
// character.
import type { BuildSettings } from './build.ts';
import type { Character } from './character.ts';
import { textOf, type RulesIndex } from '@chummer/data';

export type HouseRuleKind = 'number' | 'boolean' | 'text';

export interface HouseRule {
	/** A BuildSettings field, or `karma.<cost>` for a karma cost. */
	key: string;
	label: string;
	group: 'Creation' | 'Qualities' | 'Gameplay' | 'Karma costs' | 'Focus bonding';
	kind: HouseRuleKind;
}

const n = (key: string, label: string, group: HouseRule['group']): HouseRule => ({
	key,
	label,
	group,
	kind: 'number'
});
const b = (key: string, label: string, group: HouseRule['group']): HouseRule => ({
	key,
	label,
	group,
	kind: 'boolean'
});
const t = (key: string, label: string, group: HouseRule['group']): HouseRule => ({
	key,
	label,
	group,
	kind: 'text'
});

/** The settings a character may change, in the order the editor shows them. */
export const HOUSE_RULES: readonly HouseRule[] = [
	n('buildKarma', 'Karma to build with', 'Creation'),
	n('sumToTen', 'Sum-to-Ten total', 'Creation'),
	n('availability', 'Maximum availability', 'Creation'),
	n('nuyenMaxKarma', 'Most karma for nuyen', 'Creation'),
	t('contactPointsExpression', 'Free contact points', 'Creation'),
	t('knowledgePointsExpression', 'Free knowledge points', 'Creation'),
	b('enforceCapacity', 'Enforce capacity', 'Creation'),
	b('ignoreComplexFormLimit', 'Complex forms may pass Logic', 'Creation'),
	n('qualityKarmaLimit', 'Quality karma limit', 'Qualities'),
	b('exceedPositiveQualities', 'May exceed the positive limit', 'Qualities'),
	b(
		'exceedPositiveQualitiesCostDoubled',
		'Positive karma over the limit costs double',
		'Qualities'
	),
	b('exceedNegativeQualities', 'May exceed the negative limit', 'Qualities'),
	b('exceedNegativeQualitiesNoBonus', 'Negative karma over the limit gives nothing', 'Qualities'),
	b('enableEnemyTracking', 'Enemies cost karma', 'Qualities'),
	b('enemyKarmaQualityLimit', 'Enemy karma counts against the negative limit', 'Qualities'),
	b('useCalculatedPublicAwareness', 'Calculate public awareness', 'Gameplay'),
	b('moreLethalGameplay', 'More lethal gameplay', 'Gameplay'),
	b('unarmedImprovementsApplyToWeapons', 'Unarmed bonuses apply to weapons', 'Gameplay'),
	b('restrictRecoil', 'Restrict recoil', 'Gameplay'),
	b('allowHigherStackedFoci', 'Stacked foci may pass Force 6', 'Gameplay'),
	n('dicePenaltySustaining', 'Dice lost per sustained spell', 'Gameplay'),
	n('karma.attribute', 'Attribute (× new rating)', 'Karma costs'),
	n('karma.quality', 'Quality (× BP)', 'Karma costs'),
	n('karma.specialization', 'Specialization', 'Karma costs'),
	n('karma.knowledgeSpecialization', 'Knowledge specialization', 'Karma costs'),
	n('karma.newActiveSkill', 'New active skill', 'Karma costs'),
	n('karma.improveActiveSkill', 'Improve active skill (× new rating)', 'Karma costs'),
	n('karma.newKnowledgeSkill', 'New knowledge skill', 'Karma costs'),
	n('karma.improveKnowledgeSkill', 'Improve knowledge skill (× new rating)', 'Karma costs'),
	n('karma.newSkillGroup', 'New skill group', 'Karma costs'),
	n('karma.improveSkillGroup', 'Improve skill group (× new rating)', 'Karma costs'),
	n('karma.spell', 'Spell', 'Karma costs'),
	n('karma.newComplexForm', 'Complex form', 'Karma costs'),
	n('karma.newAIProgram', 'A.I. program', 'Karma costs'),
	n('karma.newAIAdvancedProgram', 'A.I. advanced program', 'Karma costs'),
	n('karma.contact', 'Contact (× connection + loyalty)', 'Karma costs'),
	n('karma.enemy', 'Enemy (× connection + loyalty)', 'Karma costs'),
	n('karma.nuyenPerKarma', 'Nuyen per karma', 'Karma costs'),
	n('karma.initiation', 'Initiation (× grade)', 'Karma costs'),
	n('karma.initiationFlat', 'Initiation (flat)', 'Karma costs'),
	n('karma.metamagic', 'Metamagic', 'Karma costs'),
	n('karma.enhancement', 'Enhancement', 'Karma costs'),
	n('karma.technique', 'Martial arts technique', 'Karma costs'),
	n('karma.spirit', 'Spirit (× services)', 'Karma costs'),
	n('karma.spiritFettering', 'Spirit fettering', 'Karma costs'),
	n('karma.mysticAdeptPowerPoint', 'Mystic adept power point', 'Karma costs'),
	n('karma.carryover', 'Karma carried into play', 'Karma costs')
];

const FOCUS_RULE = 'karma.foci.';

export class HouseRuleError extends Error {}

export type HouseRuleCommand =
	| { type: 'setHouseRule'; key: string; value: number | boolean | string | null }
	| { type: 'clearHouseRules' }
	| { type: 'setGameplayOption'; settings: string };

/** The rule a key names, including the per-focus bonding costs. */
export function houseRule(key: string): HouseRule | undefined {
	if (key.startsWith(FOCUS_RULE) && key.length > FOCUS_RULE.length)
		return { key, label: key.slice(FOCUS_RULE.length), group: 'Focus bonding', kind: 'number' };
	return HOUSE_RULES.find((r) => r.key === key);
}

function valid(rule: HouseRule, value: unknown): boolean {
	if (rule.kind === 'boolean') return typeof value === 'boolean';
	if (rule.kind === 'text') return typeof value === 'string' && value.length <= 500;
	return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1e7;
}

/**
 * Settings with the character's house rules laid over them. Overrides with an unknown key or the
 * wrong kind of value (say, from an older document) are ignored.
 */
export function applyHouseRules(
	settings: BuildSettings,
	overrides: Character['houseRules']
): BuildSettings {
	const entries = Object.entries(overrides ?? {});
	if (!entries.length) return settings;
	const out: BuildSettings = {
		...settings,
		karma: { ...settings.karma, foci: { ...settings.karma.foci } }
	};
	for (const [key, value] of entries) {
		const rule = houseRule(key);
		if (!rule || !valid(rule, value)) continue;
		if (key.startsWith(FOCUS_RULE)) {
			const focus = key.slice(FOCUS_RULE.length);
			if (focus in out.karma.foci) out.karma.foci[focus] = value as number;
		} else if (key.startsWith('karma.')) {
			(out.karma as unknown as Record<string, unknown>)[key.slice(6)] = value;
		} else {
			(out as unknown as Record<string, unknown>)[key] = value;
		}
	}
	return out;
}

/** The value a house rule key has in `settings`. */
export function houseRuleValue(
	settings: BuildSettings,
	key: string
): number | boolean | string | undefined {
	if (key.startsWith(FOCUS_RULE)) return settings.karma.foci[key.slice(FOCUS_RULE.length)];
	const [obj, field] = key.startsWith('karma.')
		? [settings.karma as unknown as Record<string, unknown>, key.slice(6)]
		: [settings as unknown as Record<string, unknown>, key];
	const v = obj[field];
	return typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string' ? v : undefined;
}

/** The gameplay options (settings.xml entries) a character can be built with. */
export function gameplayOptions(
	rules: RulesIndex
): { id: string; name: string; buildMethod: string }[] {
	return (rules.bundle.files['settings.xml']?.settings ?? []).map((r) => ({
		id: r.id,
		name: r.name.trim(),
		buildMethod: textOf(r.node, 'buildmethod') ?? ''
	}));
}

/** Apply a house rule command to `doc` in place. */
export function applyHouseRuleCommand(
	doc: Character,
	cmd: HouseRuleCommand,
	rules: RulesIndex
): void {
	switch (cmd.type) {
		case 'setHouseRule': {
			const rule = houseRule(cmd.key);
			if (!rule) throw new HouseRuleError(`There is no house rule called ${cmd.key}.`);
			if (cmd.value === null) {
				delete doc.houseRules[cmd.key];
				return;
			}
			if (!valid(rule, cmd.value))
				throw new HouseRuleError(
					`${rule.label} needs a ${rule.kind === 'boolean' ? 'yes or no' : rule.kind}.`
				);
			doc.houseRules[cmd.key] = cmd.value;
			return;
		}
		case 'clearHouseRules':
			doc.houseRules = {};
			return;
		case 'setGameplayOption': {
			if (doc.created)
				throw new HouseRuleError('The gameplay option can only change during creation.');
			const option = gameplayOptions(rules).find(
				(o) => o.id === cmd.settings || o.name === cmd.settings
			);
			if (!option) throw new HouseRuleError(`There is no gameplay option called ${cmd.settings}.`);
			if (option.buildMethod && option.buildMethod !== doc.buildMethod)
				throw new HouseRuleError(`${option.name} is for a different build method.`);
			doc.settings = option.id;
			return;
		}
	}
}
