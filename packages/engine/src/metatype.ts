// SPDX-License-Identifier: GPL-3.0-or-later
// What a metatype gives its characters besides attributes: its bonus, qualities and natural weapons.
import { childNode, childNodes, textOf, type RulesIndex, type XmlNodeJson } from '@chummer/data';
import type { Character } from './character.ts';

/** The record of the character's metatype, or of its metavariant. */
export function metatypeNode(doc: Character, rules: RulesIndex): XmlNodeJson | undefined {
	const { metatype } = doc;
	const node = rules.find('metatype', metatype.sourceId ?? '', metatype.name)?.node;
	const variant = metatype.metavariant;
	if (!variant) return node;
	return (
		childNodes(childNode(node, 'metavariants'), 'metavariant').find(
			(v) =>
				(!!variant.sourceId && textOf(v, 'id')?.toLowerCase() === variant.sourceId.toLowerCase()) ||
				textOf(v, 'name') === variant.name
		) ?? node
	);
}

/** A quality every member of the metatype has. */
export interface MetatypeQuality {
	name: string;
	type: 'Positive' | 'Negative';
	extra?: string;
	node?: XmlNodeJson;
}

/**
 * The qualities of the metatype that the document does not list. Port of
 * Chummer/Backend/Characters/Character.cs: CreateAsync, which adds them with the origin Metatype
 * and no karma cost. Characters imported from Chummer have them among their own.
 */
export function metatypeQualities(doc: Character, rules: RulesIndex): MetatypeQuality[] {
	const own = childNode(metatypeNode(doc, rules), 'qualities');
	return (['Positive', 'Negative'] as const).flatMap((type) =>
		childNodes(childNode(own, type.toLowerCase()), 'quality').flatMap((q) => {
			const name = q.t?.trim();
			if (!name || doc.qualities.some((x) => x.name === name)) return [];
			return [{ name, type, extra: q.a?.select, node: rules.find('quality', '', name)?.node }];
		})
	);
}

export interface NaturalWeapon {
	id: string;
	name: string;
	/** Fields named as in weapons.xml. */
	node: XmlNodeJson;
}

/**
 * The weapons of the character's body: the unarmed attack everyone has, and claws, bites and the
 * like that the metatype, qualities and powers give, where the document does not list them.
 * Port of Chummer/Backend/Improvements/AddImprovementCollection.cs: naturalweapon, and of
 * Character.cs: CreateAsync, which adds the unarmed attack. CHUMMER: Chummer saves them with the
 * character, so imported characters have them already.
 */
export function naturalWeapons(doc: Character, rules: RulesIndex): NaturalWeapon[] {
	const out: NaturalWeapon[] = [];
	const add = (id: string, name: string, node: XmlNodeJson) => {
		if (doc.weapons.some((w) => w.name === name) || out.some((w) => w.name === name)) return;
		out.push({ id, name, node });
	};
	const unarmed = rules.find('weapon', '', 'Unarmed Attack');
	if (unarmed && !doc.ai) add('natural-unarmed', unarmed.name, unarmed.node);
	const sources: { id: string; name: string; node?: XmlNodeJson }[] = [
		{ id: 'metatype', name: doc.metatype.name, node: metatypeNode(doc, rules) },
		...metatypeQualities(doc, rules).map((q) => ({ id: `metatype-${q.name}`, ...q })),
		...doc.qualities.map((q) => ({
			id: q.id,
			name: q.name,
			node: rules.find('quality', q.sourceId ?? '', q.name)?.node
		})),
		...doc.critterPowers.map((c) => ({
			id: c.id,
			name: c.name,
			node: rules.find('critterPower', c.sourceId ?? '', c.name)?.node
		}))
	];
	for (const s of sources)
		for (const [n, w] of childNodes(childNode(s.node, 'bonus'), 'naturalweapon').entries()) {
			const field = (key: string, fallback: string) => ({ n: key, t: textOf(w, key) ?? fallback });
			const name = textOf(w, 'name') ?? s.name;
			add(`natural-${s.id}-${n}`, name, {
				n: 'weapon',
				c: [
					{ n: 'name', t: name },
					{ n: 'category', t: 'Critter' },
					{ n: 'type', t: 'Melee' },
					field('reach', '0'),
					field('accuracy', 'Physical'),
					field('damage', '({STR})S'),
					field('ap', '0'),
					field('useskill', ''),
					...(textOf(w, 'useskillspec') ? [field('useskillspec', '')] : []),
					{ n: 'mode', t: '0' },
					{ n: 'ammo', t: '0' },
					field('source', 'SR5'),
					field('page', '0')
				]
			});
		}
	return out;
}
