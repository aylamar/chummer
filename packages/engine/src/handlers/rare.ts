// SPDX-License-Identifier: GPL-3.0-or-later
// Bonuses only a few records use: critter powers, spirit choices, paragon action pools and
// penalty-free sustaining. Each port cites its method in
// Chummer/Backend/Improvements/AddImprovementCollection.cs.
//
// CHUMMER: where Chummer creates an item (a critter power) and keys the improvement by that
// item's id, the document stores choices only, so the improvement carries the item's name (and
// its rating and choice in `rating` and `target`) and the sheet lists it.
import type { XmlNodeJson } from '@chummer/data';
import { childrenOf, innerText, registerHandler, textIn, type BonusContext } from '../bonus.ts';

/** Port of AddImprovementCollection.penaltyfreesustain: value is the most Force, rating the count. */
registerHandler('penaltyfreesustain', (node, ctx) => {
	const count = textIn(node, 'count');
	const force = textIn(node, 'force');
	ctx.add('PenaltyFreeSustain', innerTextOfOwn(node), {
		value: force !== undefined ? ctx.int(force) : Number.MAX_SAFE_INTEGER,
		rating: count !== undefined ? ctx.int(count) : 1
	});
});

/** The text directly in a node, leaving out its child elements (InnerText of a bare value). */
function innerTextOfOwn(node: XmlNodeJson): string {
	return node.c?.length ? '' : innerText(node).trim();
}

/**
 * Port of AddImprovementCollection.actiondicepool: dice for one action, the stored choice or the
 * named action. CHUMMER: without either Chummer asks from actions.xml; that list is not offered.
 */
registerHandler('actiondicepool', (node, ctx) => {
	const action = ctx.forcedValue || textIn(node, 'name') || '';
	if (!action) {
		ctx.warn('actiondicepool needs an action.');
		return;
	}
	ctx.selectedValue = action;
	ctx.add('ActionDicePool', action, { value: ctx.dec(textIn(node, 'val')) });
});

/** Port of AddImprovementCollection.critterpowers: powers the item gives, with rating and choice. */
registerHandler('critterpowers', (node, ctx) => {
	for (const p of childrenOf(node, 'power')) {
		const name = innerText(p).trim();
		if (!name) continue;
		const rating = p.a?.rating ? ctx.int(p.a.rating) : 0;
		ctx.add('CritterPower', name, { rating, ...(p.a?.select ? { target: p.a.select } : {}) });
	}
});

/**
 * Port of AddImprovementCollection.optionalpowers: one of the listed powers, the stored choice.
 * CHUMMER: Chummer asks `count` times; a stored extra holds one answer per comma.
 */
registerHandler('optionalpowers', (node, ctx) => {
	const options = childrenOf(node, 'optionalpower').map((p) => ({
		name: innerText(p).trim(),
		select: p.a?.select,
		label: optionalPowerLabel(innerText(p).trim(), p.a?.select)
	}));
	const count = Math.max(1, node.a?.count ? ctx.int(node.a.count) : 1);
	for (let i = 0; i < count; i++) {
		const chosen = options.length === 1 ? options[0]!.label : ctx.nextForcedValue();
		const option = options.find((o) => o.label === chosen);
		if (!option) {
			ctx.warn(`Choose an optional power (${options.map((o) => o.label).join(', ')}).`);
			return;
		}
		ctx.select(option.label);
		ctx.add('CritterPower', option.name, {
			rating: 0,
			...(option.select ? { target: option.select } : {})
		});
	}
});

/** How an optional power is offered: "Enhanced Senses (Hearing)". */
export function optionalPowerLabel(name: string, select?: string): string {
	return select ? `${name} (${select})` : name;
}

/** Port of AddImprovementCollection.critterpowerlevels. */
registerHandler('critterpowerlevels', (node, ctx) => {
	for (const p of childrenOf(node, 'power')) {
		const name = textIn(p, 'name');
		if (name) ctx.add('CritterPowerLevel', name, { value: ctx.dec(textIn(p, 'val')) });
	}
});

/** Port of AddImprovementCollection.limitcritterpowercategory. */
registerHandler('limitcritterpowercategory', (node, ctx) =>
	ctx.add('LimitCritterPowerCategory', innerText(node).trim())
);

/**
 * Port of AddImprovementCollection.AddSpiritOrSprite: the spirit chosen from the listed ones
 * (any, when none are listed). One listed spirit is taken without asking.
 */
function spiritChoice(
	node: XmlNodeJson,
	ctx: BonusContext,
	type: 'AddSpirit' | 'LimitSpiritCategory'
) {
	const allowed = childrenOf(node, 'spirit')
		.map((s) => innerText(s).trim())
		.filter(Boolean);
	const chosen = allowed.length === 1 ? allowed[0]! : ctx.nextForcedValue();
	if (!chosen || (allowed.length && !allowed.includes(chosen))) {
		ctx.warn(`Choose a spirit${allowed.length ? ` (${allowed.join(', ')})` : ''}.`);
		return;
	}
	if (textIn(node, 'addtoselected') !== 'False') ctx.select(chosen);
	ctx.add(type, chosen);
}

/**
 * Port of AddImprovementCollection.addspirit. CHUMMER: with a skill attribute Chummer asks once
 * per (skill rating / ratingdivisor) and records AddSpiritSkill; this port asks once.
 */
registerHandler('addspirit', (node, ctx) => spiritChoice(node, ctx, 'AddSpirit'));

/** Port of AddImprovementCollection.limitspiritcategory. */
registerHandler('limitspiritcategory', (node, ctx) =>
	spiritChoice(node, ctx, 'LimitSpiritCategory')
);
