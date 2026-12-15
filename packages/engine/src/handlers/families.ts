// SPDX-License-Identifier: GPL-3.0-or-later
// Bonus handlers that share a shape. Generated from Chummer/Backend/Improvements/
// AddImprovementCollection.cs by matching the handler bodies against three patterns.
import { innerText, registerHandler, textIn } from '../bonus.ts';
import type { ImprovementType } from '../improvement-types.ts';

/**
 * Cost modifiers: <name> (when the handler reads it), <val>, <min>, <max>, <condition>.
 * e.g. attributekarmacost, skillcategorypointcostmultiplier.
 */
export const COST_HANDLERS: Record<string, [ImprovementType, boolean]> = {
	attributekarmacost: ['AttributeKarmaCost', true],
	activeskillkarmacost: ['ActiveSkillKarmaCost', true],
	skillgroupkarmacost: ['SkillGroupKarmaCost', true],
	knowledgeskillkarmacost: ['KnowledgeSkillKarmaCost', true],
	knowledgeskillkarmacostmin: ['KnowledgeSkillKarmaCostMinimum', false],
	skillgroupcategorykarmacost: ['SkillGroupCategoryKarmaCost', true],
	skillcategorykarmacost: ['SkillCategoryKarmaCost', true],
	skillcategoryspecializationkarmacost: ['SkillCategorySpecializationKarmaCost', true],
	attributepointcost: ['AttributePointCost', true],
	activeskillpointcost: ['ActiveSkillPointCost', true],
	skillgrouppointcost: ['SkillGroupPointCost', true],
	knowledgeskillpointcost: ['KnowledgeSkillPointCost', true],
	skillgroupcategorypointcost: ['SkillGroupCategoryPointCost', true],
	skillcategorypointcost: ['SkillCategoryPointCost', true],
	attributekarmacostmultiplier: ['AttributeKarmaCostMultiplier', true],
	activeskillkarmacostmultiplier: ['ActiveSkillKarmaCostMultiplier', true],
	skillgroupkarmacostmultiplier: ['SkillGroupKarmaCostMultiplier', true],
	knowledgeskillkarmacostmultiplier: ['KnowledgeSkillKarmaCostMultiplier', true],
	skillgroupcategorykarmacostmultiplier: ['SkillGroupCategoryKarmaCostMultiplier', true],
	skillcategorykarmacostmultiplier: ['SkillCategoryKarmaCostMultiplier', true],
	skillcategoryspecializationkarmacostmultiplier: [
		'SkillCategorySpecializationKarmaCostMultiplier',
		true
	],
	attributepointcostmultiplier: ['AttributePointCostMultiplier', true],
	activeskillpointcostmultiplier: ['ActiveSkillPointCostMultiplier', true],
	skillgrouppointcostmultiplier: ['SkillGroupPointCostMultiplier', true],
	knowledgeskillpointcostmultiplier: ['KnowledgeSkillPointCostMultiplier', true],
	skillgroupcategorypointcostmultiplier: ['SkillGroupCategoryPointCostMultiplier', true],
	skillcategorypointcostmultiplier: ['SkillCategoryPointCostMultiplier', true]
};

/** Cost of new spells, forms and programs: the type and condition attributes, the text as value. */
export const TYPED_HANDLERS: Record<string, ImprovementType> = {
	newspellkarmacost: 'NewSpellKarmaCost',
	newspellkarmacostmultiplier: 'NewSpellKarmaCostMultiplier'
};

/** A fixed improved name and the text as value, e.g. sociallimit. */
export const NAMED_HANDLERS: Record<string, [ImprovementType, string]> = {
	physicallimit: ['PhysicalLimit', 'Physical'],
	mentallimit: ['MentalLimit', 'Mental'],
	sociallimit: ['SocialLimit', 'Social']
};

for (const [name, [type, hasName]] of Object.entries(COST_HANDLERS))
	registerHandler(name, (node, ctx) =>
		ctx.add(type, hasName ? (textIn(node, 'name') ?? '') : '', {
			value: ctx.dec(textIn(node, 'val')),
			min: ctx.int(textIn(node, 'min')),
			max: ctx.int(textIn(node, 'max')),
			condition: textIn(node, 'condition') ?? ''
		})
	);
for (const [name, type] of Object.entries(TYPED_HANDLERS))
	registerHandler(name, (node, ctx) =>
		ctx.add(type, node.a?.type ?? '', {
			value: ctx.dec(innerText(node)),
			condition: node.a?.condition ?? ''
		})
	);
for (const [name, [type, improved]] of Object.entries(NAMED_HANDLERS))
	registerHandler(name, (node, ctx) =>
		ctx.add(type, improved, { value: ctx.dec(innerText(node)) })
	);

// Port of AddImprovementCollection.cs: focusbindingkarmacost and focusbindingkarmamultiplier: the
// focus name, the value, and <extracontains> as the target.
for (const [name, type] of [
	['focusbindingkarmacost', 'FocusBindingKarmaCost'],
	['focusbindingkarmamultiplier', 'FocusBindingKarmaMultiplier']
] as const)
	registerHandler(name, (node, ctx) =>
		ctx.add(type, textIn(node, 'name') ?? '', {
			value: ctx.dec(textIn(node, 'val')),
			target: textIn(node, 'extracontains') ?? ''
		})
	);
