// SPDX-License-Identifier: GPL-3.0-or-later
// Adept powers with the levels and power points that mentor spirits and qi foci give for free.
import {
	childNode,
	childNodes,
	numberOf,
	textOf,
	type RulesIndex,
	type XmlNodeJson
} from '@chummer/data';
import type { Character } from './character.ts';
import type { Improvement } from './improvement.ts';
import { attributeOptions, skillOptions, type PromptSkill } from './prompts.ts';

type Power = Character['powers'][number];

export interface AdeptPower {
	/** The character's own, or one that only the free levels bring, with rating 0. */
	power: Power;
	node: XmlNodeJson | undefined;
	/** Levels that cost nothing. */
	free: number;
	/** Bought and free levels, up to the most the power can have. */
	total: number;
	/** What it costs in power points, before the discounts of a way or a geas. */
	points: number;
	/** Not among the character's own powers. */
	granted: boolean;
}

/** The id of a power that an item brings along: that item's, and which of its powers it is. */
const grantedId = (owner: string, n: number) => `${owner}-power-${n}`;

/**
 * The adept powers a character has. Ports of Power.cs: FreePoints, FreeLevels, TotalRating,
 * TotalMaximumLevels and PowerPoints, and of AddImprovementCollection.cs: specificpower and
 * selectpowers, which add a power of rating 0 when the character lacks the one they raise. Here such
 * a power is worked out from the improvement instead, so it leaves with what granted it.
 *
 * `mag` is the total Magic; without it, Magic does not limit the levels.
 *
 * CHUMMER: Improved Ability is not limited to half the skill, as elsewhere in this engine.
 */
export function adeptPowers(
	doc: Pick<Character, 'powers'>,
	improvements: readonly Improvement[],
	rules: RulesIndex,
	mag = Infinity
): AdeptPower[] {
	const boosts = improvements.filter(
		(i) => i.enabled && (i.type === 'AdeptPowerFreeLevels' || i.type === 'AdeptPowerFreePoints')
	);
	const powers = doc.powers.map((power) => ({
		power,
		granted: false,
		boosts: [] as Improvement[]
	}));
	const counts = new Map<string, number>();
	for (const i of boosts) {
		const extra = i.uniqueName ?? '';
		const n = counts.get(i.sourceName) ?? 0;
		counts.set(i.sourceName, n + 1);
		const named = powers.filter((p) => p.power.name === i.improvedName);
		let own =
			named.find((p) => (p.power.extra ?? '') === extra) ??
			// A choice that is not made yet can be that of a power the character has.
			(extra ? undefined : named.find((p) => !p.granted));
		if (!own) {
			const rec = rules.find('power', '', i.improvedName);
			own = {
				power: {
					id: grantedId(i.sourceName, n),
					sourceId: rec?.id.toLowerCase(),
					name: i.improvedName,
					extra: extra || undefined,
					source: rec?.source || undefined,
					page: rec?.page || undefined,
					addedBy: i.sourceName,
					rating: 0,
					discountedAdeptWay: false,
					discountedGeas: false
				} as Power,
				granted: true,
				boosts: []
			};
			powers.push(own);
		}
		own.boosts.push(i);
	}
	return powers.map(({ power, granted, boosts }) => {
		const node = (rules.find('power', power.sourceId ?? '', power.name)?.node ?? power.snapshot) as
			XmlNodeJson | undefined;
		const levels = textOf(node, 'levels') === 'True';
		const perLevel = numberOf(node, 'points');
		const extraCost = numberOf(node, 'extrapointcost');
		const sum = (type: string) => boosts.reduce((n, i) => n + (i.type === type ? i.rating : 0), 0);
		const freePoints = sum('AdeptPowerFreePoints') * 0.25;
		let free = sum('AdeptPowerFreeLevels');
		// The first level of a power with an extra cost has to be paid in full.
		if (power.rating + free === 0 && extraCost > 0) {
			const rest = freePoints - perLevel - extraCost;
			if (rest >= 0) free += 1 + Math.floor(rest);
		} else if (perLevel > 0) free += Math.floor(freePoints / perLevel);
		free = Math.min(free, mag);
		const most = levels ? Math.min(numberOf(node, 'maxlevels') || Infinity, mag) : 1;
		const total = Math.min(power.rating + free, most);
		let points = 0;
		if (power.rating && (levels || !free))
			points =
				extraCost +
				(free * perLevel >= freePoints ? power.rating * perLevel : total * perLevel - freePoints);
		return { power, node, free, total, points: Math.max(0, points), granted };
	});
}

/** The first select of a power's bonus, or of the bonus that stands in for it. */
const selectOf = (bonus: XmlNodeJson | undefined) =>
	bonus?.c?.find((c) => c.n.startsWith('select'));

/** The choice a granted power needs. A list with one option is no choice. */
export function grantedPowerSelect(
	power: XmlNodeJson | undefined,
	grant: XmlNodeJson
): XmlNodeJson | undefined {
	const select = selectOf(childNode(grant, 'bonusoverride')) ?? selectOf(childNode(power, 'bonus'));
	return select;
}

/** The attribute a granted power is fixed to, if any. */
export function fixedAttribute(select: XmlNodeJson | undefined): string | undefined {
	const listed = childNodes(select, 'attribute');
	return select?.n === 'selectattribute' && listed.length === 1 ? listed[0]!.t : undefined;
}

export interface PowerQuestion {
	/** Which choice of the mentor it belongs to, and which of the answers of that choice it is. */
	choice: 1 | 2;
	index: number;
	label: string;
	/** What can be picked. Without it the answer is typed in. */
	options?: string[];
	value: string;
}

const answersOf = (text: string | undefined) => (text ?? '').split(',').map((x) => x.trim());

/**
 * What the player still picks for the adept powers of the mentor spirit, such as the skill of
 * Improved Ability. The answers are kept in the mentor's extra1 and extra2, as Chummer names them.
 */
export function mentorQuestions(
	doc: Character,
	rules: RulesIndex,
	skills: readonly PromptSkill[]
): PowerQuestion[] {
	const mentor = doc.mentorSpirits[0];
	if (!doc.adept || !mentor) return [];
	const node = (rules.find('mentorSpirit', mentor.sourceId ?? '', mentor.name)?.node ??
		mentor.snapshot) as XmlNodeJson | undefined;
	const options = childNodes(childNode(node, 'choices'), 'choice');
	return ([1, 2] as const).flatMap((choice) => {
		const picked = mentor.choices?.[`choice${choice}`];
		const bonus = childNode(
			options.find((o) => picked && textOf(o, 'name') === picked),
			'bonus'
		);
		const values = answersOf(mentor.choices?.[`extra${choice}`]);
		const out: PowerQuestion[] = [];
		const ask = (label: string, list?: string[]) => {
			const index = out.length;
			out.push({ choice, index, label, options: list, value: values[index] ?? '' });
		};
		for (const n of bonus?.c ?? []) {
			if (n.n === 'selectpowers')
				for (const s of childNodes(n, 'selectpower'))
					ask(
						'Power',
						answersOf(s.a?.limittopowers).filter((x) => rules.find('power', '', x))
					);
			if (n.n !== 'specificpower') continue;
			const name = textOf(n, 'name') ?? '';
			const select = grantedPowerSelect(rules.find('power', '', name)?.node, n);
			if (!select || fixedAttribute(select)) continue;
			if (select.n === 'selectskill') ask(name, skillOptions(select, rules, skills));
			else if (select.n === 'selectattribute') ask(name, attributeOptions(select, doc));
			else if (select.n === 'selectlimit') ask(name, ['Physical', 'Mental', 'Social']);
			else ask(name);
		}
		return out;
	});
}

/** The answers with one of them changed, as they are kept in the mentor's extra1 or extra2. */
export function withAnswer(text: string | undefined, index: number, value: string): string {
	const all = answersOf(text);
	while (all.length <= index) all.push('');
	all[index] = value.replaceAll(',', ' ').trim();
	return all.join(', ');
}

/**
 * The powers a qi focus can hold. Port of SelectPower.cs; a power that asks for a skill or an
 * attribute is listed once for each, named as Chummer names it. CHUMMER: the list is not limited to
 * what the Force pays for.
 */
export function qiFocusPowers(
	doc: Character,
	rules: RulesIndex,
	skills: readonly PromptSkill[]
): string[] {
	return (rules.bundle.files['powers.xml']?.powers ?? [])
		.filter((r) => !childNode(r.node, 'hide'))
		.flatMap((r) => {
			const select = selectOf(childNode(r.node, 'bonus'));
			const options =
				select?.n === 'selectskill'
					? skillOptions(select, rules, skills)
					: select?.n === 'selectattribute'
						? attributeOptions(select, doc)
						: undefined;
			return options ? options.map((o) => `${r.name} (${o})`) : [r.name];
		})
		.filter((n, i, all) => n && !n.includes(',') && all.indexOf(n) === i)
		.sort((a, b) => a.localeCompare(b));
}

/** A power as Chummer names it, such as "Improved Ability (skill) (Gymnastics)", in its parts. */
export function splitPowerName(
	shown: string,
	exists: (name: string) => boolean
): { name: string; extra: string } {
	const m = /^(.*) \(([^()]*)\)$/.exec(shown);
	if (!exists(shown) && m && exists(m[1]!)) return { name: m[1]!, extra: m[2]! };
	return { name: shown, extra: '' };
}
