// SPDX-License-Identifier: GPL-3.0-or-later
// Bonus handlers for choices and for things an item brings along: spells, programs, echoes, martial
// arts and ware. The things themselves are items of the document, added with the item that grants
// them (see grants.ts), so those handlers only record the choice, and that there is something.
import { childOf, childrenOf, innerText, registerHandler, textIn } from '../bonus.ts';
import type { ImprovementType } from '../improvement-types.ts';

/** Port of AddImprovementCollection.dealerconnection: 10% off one kind of vehicle. */
registerHandler('dealerconnection', (_node, ctx) => {
	if (!ctx.forcedValue) return ctx.warn('dealerconnection needs a choice');
	ctx.select(ctx.forcedValue);
	ctx.add('DealerConnection', ctx.forcedValue, { uniqueName: ctx.forcedValue });
});

/** Port of AddImprovementCollection.freespells: the unique name keeps its limits, if any. */
registerHandler('freespells', (node, ctx) => {
	const uniqueName = node.a?.limit ?? '';
	if (node.a?.attribute) ctx.add('FreeSpellsATT', node.a.attribute, { uniqueName });
	else if (node.a?.skill) ctx.add('FreeSpellsSkill', node.a.skill, { uniqueName });
	else ctx.add('FreeSpells', '', { value: ctx.dec(innerText(node)) });
});

/** Port of AddImprovementCollection.selectlimit. */
registerHandler('selectlimit', (node, ctx) => {
	const listed = childrenOf(node, 'limit').map((n) => n.t ?? '');
	const limit = ctx.forcedValue || (listed.length === 1 ? listed[0]! : '');
	const type = (
		{ mental: 'MentalLimit', social: 'SocialLimit', physical: 'PhysicalLimit' } as Record<
			string,
			ImprovementType
		>
	)[limit.toLowerCase()];
	if (!type) return ctx.warn('selectlimit needs a choice');
	ctx.select(limit);
	const val = ctx.dec(textIn(node, 'val'));
	ctx.add(type, childOf(node, 'affectbase') ? `${limit}Base` : limit, {
		value: val,
		min: ctx.int(textIn(node, 'min')),
		max: ctx.int(textIn(node, 'max')),
		augmented: val,
		augmentedMax: ctx.int(textIn(node, 'aug'))
	});
});

/** Port of AddImprovementCollection.swapskillattribute and swapskillspecattribute. */
for (const [name, type] of [
	['swapskillattribute', 'SwapSkillAttribute'],
	['swapskillspecattribute', 'SwapSkillSpecAttribute']
] as const)
	registerHandler(name, (node, ctx) => {
		const attributes = childrenOf(node, 'attribute').map((n) => n.t ?? '');
		const attribute = attributes.length === 1 ? attributes[0]! : ctx.forcedValue;
		const target = textIn(node, 'limittoskill');
		// CHUMMER: without a skill in the data Chummer asks for one; every record names it.
		if (!attribute || !target) return ctx.warn(`${name} needs a choice`);
		ctx.select(attribute);
		ctx.add(type, attribute, { target, exclude: textIn(node, 'spec') ?? '' });
	});

/** Port of AddImprovementCollection.drugpositiveattributemodifier. */
registerHandler('drugpositiveattributemodifier', (node, ctx) => {
	const value = ctx.dec(innerText(node));
	ctx.add('DrugPositiveAttributeModifier', node.a?.category ?? '', { value, augmented: value });
});

/**
 * Port of AddImprovementCollection.selectexpertise. CHUMMER: Chummer adds the expertise to the skill
 * and keys the improvement by its id. The document stores choices only, so the improvement carries the
 * expertise's name and the sheet adds it.
 */
registerHandler('selectexpertise', (node, ctx) => {
	const skill = node.a?.limittoskill ?? '';
	if (!ctx.forcedValue || !skill) return ctx.warn('selectexpertise needs a choice');
	ctx.select(ctx.forcedValue);
	ctx.add('SkillExpertise', skill, { uniqueName: ctx.forcedValue });
});

/** Port of AddImprovementCollection.selectsprite. */
registerHandler('selectsprite', (_node, ctx) => {
	if (!ctx.forcedValue) return ctx.warn('selectsprite needs a choice');
	ctx.select(ctx.forcedValue);
	ctx.add('AddSprite', ctx.forcedValue);
});

/** Port of AddImprovementCollection.selectcyberware: the choice is only a text. */
registerHandler('selectcyberware', (_node, ctx) => {
	if (!ctx.forcedValue) return ctx.warn('selectcyberware needs a choice');
	ctx.select(ctx.forcedValue);
	ctx.add('Text', ctx.forcedValue);
});

/** Ports of the handlers whose choice names the thing added with the item. */
for (const [name, type] of [
	['selectspell', 'Spell'],
	['selectinherentaiprogram', 'AIProgram'],
	['selectcontact', undefined]
] as const)
	registerHandler(name, (_node, ctx) => {
		// CHUMMER: selectcontact can also change the contact's loyalty or price; no record does.
		if (!ctx.forcedValue) return ctx.warn(`${name} needs a choice`);
		ctx.select(ctx.forcedValue);
		if (type) ctx.add(type, '');
	});
/** Ports of the handlers that name what is added themselves. As for gear, the export fills in its id. */
for (const [name, type] of [
	['addspell', 'Spell'],
	['addecho', 'Echo'],
	['addware', 'FreeWare'],
	['martialart', 'MartialArt']
] as const)
	registerHandler(name, (node, ctx) =>
		ctx.add(type, '', { rating: ctx.int(textIn(node, 'rating') ?? '1') })
	);

/** A side, for the few bonuses that ask for one (Crystal Limb). */
registerHandler('selectside', (_node, ctx) => ctx.select(ctx.forcedValue));

/**
 * CHUMMER: Chummer has no handler for <defensetest> (Cyclopean Eye) and drops it. The quality takes a
 * die off defense tests (RF p. 120), which is what Dodge improvements count for.
 */
registerHandler('defensetest', (node, ctx) =>
	ctx.add('Dodge', '', { value: ctx.dec(innerText(node)) })
);

/**
 * CHUMMER: Chummer has no handler for the critter power's <uneducated> and drops it. It bars the same
 * defaulting as the quality of that name (SR5 p. 87 and 401).
 */
registerHandler('uneducated', (_node, ctx) => {
	for (const category of ['Professional', 'Academic', 'Technical Active'])
		ctx.add('BlockSkillCategoryDefault', category);
});

/**
 * Port of AddImprovementCollection.availability (Bad Credit). The app does not work out availability in
 * play, so it only shows under the character's bonuses.
 */
registerHandler('availability', (node, ctx) =>
	ctx.add('Availability', node.a?.id ?? '', {
		value: ctx.dec(innerText(node)),
		condition: node.a?.condition ?? ''
	})
);
