// SPDX-License-Identifier: GPL-3.0-or-later
// Spells, programs, echoes, martial arts and ware that an item's bonus brings along. They are items
// of the document that name the one that granted them, cost nothing and go when it goes.
import {
	childNode,
	childNodes,
	nodeText,
	numberOf,
	textOf,
	type DataRecord,
	type ItemKind,
	type RulesIndex,
	type XmlNodeJson
} from '@chummer/data';
import type { Character } from './character.ts';

const isTrue = (s: string | undefined) => s?.toLowerCase() === 'true';

/** Grade -1 marks what came with something else, as Chummer has it. */
const GRANTED = -1;

/**
 * Add what the bonus of `node` brings along. `choice` is the item's extra. Ports of
 * AddImprovementCollection.cs: selectspell, addspell, selectinherentaiprogram, addecho, martialart and
 * addware.
 */
export function grantItems(
	doc: Character,
	node: XmlNodeJson | undefined,
	addedBy: string,
	choice: string | undefined,
	ctx: { rules: RulesIndex; newId: () => string }
): void {
	const bonus = childNode(node, 'bonus');
	if (!bonus) return;
	const base = (r: DataRecord) => ({
		id: ctx.newId(),
		sourceId: r.id.toLowerCase(),
		name: r.name,
		category: r.category || undefined,
		source: r.source || undefined,
		page: r.page || undefined,
		addedBy
	});
	const find = (kind: ItemKind, name: string | undefined) =>
		name ? ctx.rules.find(kind, name, name) : undefined;
	const spell = (r: DataRecord | undefined, a: Record<string, string> = {}) => {
		if (!r) return;
		doc.spells.push({
			...base(r),
			limited: isTrue(a.limited),
			extended: isTrue(a.extended),
			alchemical: isTrue(a.alchemical),
			freeBonus: false,
			grade: GRANTED
		});
	};
	// CHUMMER: a spell or program that itself asks for a text gets none here; it can be edited in.
	if (childNode(bonus, 'selectspell')) spell(find('spell', choice));
	for (const n of childNodes(bonus, 'addspell')) spell(find('spell', nodeText(n).trim()), n.a);
	if (childNode(bonus, 'selectinherentaiprogram')) {
		const r = find('aiProgram', choice);
		if (r) doc.aiPrograms.push({ ...base(r), free: true });
	}
	for (const n of childNodes(bonus, 'addecho')) {
		const r = find('echo', nodeText(n).trim());
		if (r)
			doc.metamagics.push({
				...base(r),
				extra: n.a?.select || undefined,
				kind: 'Echo',
				grade: GRANTED,
				paidWithKarma: false
			});
	}
	for (const n of childNodes(bonus, 'martialart')) {
		const r = find('martialArt', nodeText(n).trim());
		if (r) doc.martialArts.push({ ...base(r), free: true, techniques: [] });
	}
	for (const n of childNodes(bonus, 'addware')) {
		// CHUMMER: Chummer only reads the name, so Revitalization, which names the Essence hole by its
		// id, fails there. Here it gives back the Essence it should (CF p. 157).
		const key = textOf(n, 'name') ?? textOf(n, 'id');
		const kind = textOf(n, 'type')?.toLowerCase() === 'bioware' ? 'bioware' : 'cyberware';
		const r = find(kind, key);
		if (r)
			doc.cyberware.push({
				...base(r),
				// As for anything else, a price is only kept where it is not the record's own.
				...(textOf(r.node, 'cost') === '0' ? {} : { cost: '0' }),
				kind: kind === 'bioware' ? 'Bioware' : 'Cyberware',
				grade: textOf(n, 'grade') ?? 'None',
				rating: numberOf(n, 'rating', 1),
				includedInParent: false,
				essenceDiscount: 0,
				prototypeTranshuman: false,
				wirelessOn: false,
				children: [],
				gear: []
			});
	}
}

/** Take away what the item with this id brought along. */
export function removeGranted(doc: Character, id: string): void {
	const own = (x: { addedBy?: string }) => x.addedBy !== id;
	doc.qualities = doc.qualities.filter(own);
	doc.gear = doc.gear.filter(own);
	doc.spells = doc.spells.filter(own);
	doc.aiPrograms = doc.aiPrograms.filter(own);
	doc.metamagics = doc.metamagics.filter(own);
	doc.martialArts = doc.martialArts.filter(own);
	doc.cyberware = doc.cyberware.filter(own);
}
