// SPDX-License-Identifier: GPL-3.0-or-later
// Bonuses of ware that counts as a pair: two cyberfins, or Wired Reflexes with Reaction Enhancers.
import { childNode, childNodes, nodeText, type XmlNodeJson } from '@chummer/data';
import type { Character, Cyberware } from './character.ts';

export interface PairBonus {
	ware: Cyberware;
	bonus: XmlNodeJson;
	/** What is added to the ware's id for the improvements' source name. */
	suffix: 'Pair' | 'WirelessPair';
	/** The ware's own bonus does not count beside it. */
	replaces: boolean;
}

/**
 * The bonuses of the pairs among the character's ware. Port of Cyberware.cs: CreateAsync (PairBonus and
 * IncludePair) and RefreshWirelessBonuses (WirelessPairBonus): a pair is two pieces with the same
 * choice that name each other, on different sides for one that only pairs with itself. Each piece is
 * in one pair at most, and a pair gives its bonus once, unless both of its bonuses replace the piece's
 * own. CHUMMER: modular limbs always count as plugged in, as everywhere else.
 */
export function pairBonuses(
	list: readonly Cyberware[],
	record: (w: Cyberware) => XmlNodeJson | undefined
): PairBonus[] {
	const all: { ware: Cyberware; node?: XmlNodeJson; wireless: boolean }[] = [];
	const walk = (ws: Character['cyberware'], parentWireless: boolean) => {
		for (const w of ws) {
			all.push({ ware: w, node: record(w), wireless: w.wirelessOn && parentWireless });
			walk(w.children, w.wirelessOn);
		}
	};
	walk(list as Character['cyberware'], true);
	const out: PairBonus[] = [];
	for (const [tag, include, suffix] of [
		['pairbonus', 'pairinclude', 'Pair'],
		['wirelesspairbonus', 'wirelesspairinclude', 'WirelessPair']
	] as const) {
		const pieces = all.flatMap(({ ware, node, wireless }) => {
			const bonus = childNode(node, tag);
			if (!bonus || (suffix === 'WirelessPair' && !wireless)) return [];
			const listed = childNode(node, include);
			const names = childNodes(listed, 'name').map((n) => nodeText(n).trim());
			if (listed?.a?.includeself !== 'False') names.push(ware.name);
			return [{ ware, bonus, names, replaces: bonus.a?.mode === 'replace' }];
		});
		const paired = new Set<string>();
		for (const p of pieces) {
			if (paired.has(p.ware.id)) continue;
			const sided = !!p.ware.location && p.names.every((n) => n === p.ware.name);
			const other = pieces.find(
				(x) =>
					x !== p &&
					!paired.has(x.ware.id) &&
					p.names.includes(x.ware.name) &&
					(x.ware.extra ?? '') === (p.ware.extra ?? '') &&
					!(sided && x.ware.location === p.ware.location)
			);
			if (!other) continue;
			paired.add(p.ware.id).add(other.ware.id);
			for (const x of p.replaces && other.replaces ? [p, other] : [p])
				out.push({ ware: x.ware, bonus: x.bonus, suffix, replaces: x.replaces });
		}
	}
	return out;
}
