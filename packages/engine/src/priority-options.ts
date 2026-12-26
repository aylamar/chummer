// SPDX-License-Identifier: GPL-3.0-or-later
// What each priority letter gives, for the builder. Reads the same rows of priorities.xml that
// checkBuild counts with, so what is offered is what the build check allows.
import { childNode, childNodes, numberOf, textOf, type RulesIndex } from '@chummer/data';
import { buildSettings, priorityRow, PRIORITY_CATEGORIES, PRIORITY_VALUE } from './build.ts';
import type { Character } from './character.ts';

type Category = (typeof PRIORITY_CATEGORIES)[number];

export interface PriorityOption {
	letter: string;
	/** What it gives, e.g. "46 skill points, 10 group points". */
	gives: string;
}

export interface PriorityOptions {
	categories: Record<Category, PriorityOption[]>;
	/** Types of magic user at the picked Magic or Resonance letter, with what they start with. */
	talents: { value: string; gives: string }[];
	/** Sum to Ten: what the picked letters add up to, and what they may. */
	sum?: { used: number; available: number };
}

const thousands = (n: number) => n.toLocaleString('en-US');
/** "A - Any metatype" without its letter. */
const plain = (name: string | undefined) => (name ?? '').replace(/^[A-E]\s*[-–,]\s*/, '');

/** Undefined for build methods without priorities. */
export function priorityOptions(doc: Character, rules: RulesIndex): PriorityOptions | undefined {
	if (doc.buildMethod !== 'Priority' && doc.buildMethod !== 'SumtoTen') return undefined;
	const settings = buildSettings(doc, rules);
	const letters = Object.keys(PRIORITY_VALUE);
	const row = (category: string, letter: string | undefined) =>
		priorityRow(rules, category, letter, settings.priorityTable);
	const options = (
		category: string,
		gives: (node: NonNullable<ReturnType<typeof row>>) => string
	): PriorityOption[] =>
		letters.flatMap((letter) => {
			const node = row(category, letter);
			return node ? [{ letter, gives: gives(node) }] : [];
		});

	const race = doc.metatype.metavariant?.name ?? doc.metatype.name;
	const talent = childNodes(childNode(row('Talent', doc.priorities?.special), 'talents'), 'talent');
	return {
		categories: {
			metatype: options('Heritage', (node) => {
				const meta = childNodes(childNode(node, 'metatypes'), 'metatype').find(
					(m) => textOf(m, 'name') === doc.metatype.name
				);
				const variant = childNodes(childNode(meta, 'metavariants'), 'metavariant').find(
					(m) => textOf(m, 'name') === doc.metatype.metavariant?.name
				);
				const points = meta
					? `${race}: ${numberOf(variant ?? meta, 'value')} special points`
					: `not for ${race}`;
				return `${plain(textOf(node, 'name'))} (${points})`;
			}),
			attributes: options(
				'Attributes',
				(node) => `${numberOf(node, 'attributes')} attribute points`
			),
			special: options('Talent', (node) => plain(textOf(node, 'name'))),
			skills: options(
				'Skills',
				(node) =>
					`${numberOf(node, 'skills')} skill points, ${numberOf(node, 'skillgroups')} group points`
			),
			resources: options('Resources', (node) => `${thousands(numberOf(node, 'resources'))}¥`)
		},
		talents: talent.map((t) => ({
			value: textOf(t, 'value') ?? '',
			gives: (textOf(t, 'name') ?? '').replace(/^.*?\s-\s/, '').replaceAll('/', ', ')
		})),
		...(doc.buildMethod === 'SumtoTen'
			? {
					sum: {
						used: PRIORITY_CATEGORIES.reduce(
							(n, c) => n + (PRIORITY_VALUE[doc.priorities?.[c]?.[0] ?? ''] ?? 0),
							0
						),
						available: settings.sumToTen
					}
				}
			: {})
	};
}
