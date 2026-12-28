// SPDX-License-Identifier: GPL-3.0-or-later
// Move a character to another ruleset. Its choices stay as they are; only what ties them to the
// rules changes: record ids, copies of records the new ruleset lacks, saved prices and settings.
import type { ItemKind, RulesIndex, XmlNodeJson } from '@chummer/data';
import { buildSettings, parseCharacter, type Character } from '@chummer/engine';
import {
	bookOn,
	linkCharacter,
	recordFor,
	visitItems,
	type Linkable,
	type UnmatchedItem
} from './link.ts';

export interface RelinkResult {
	character: Character;
	/** Items the new ruleset has no record of. They keep a copy of the record they had. */
	unmatched: UnmatchedItem[];
}

/** The settings an unnamed character gets: the stock ones for its build method. */
const STOCK_SETTINGS = 'default.xml';

/**
 * What Chummer would have saved for an item: its copied XML, or its record in the ruleset it
 * comes from, with the item's own price and weapon fields over it.
 */
function savedXml(
	it: Linkable & { saved?: Record<string, string> },
	record: XmlNodeJson | undefined
): XmlNodeJson | undefined {
	const node = (it.snapshot as XmlNodeJson | undefined) ?? record;
	if (!node) return undefined;
	const own: Record<string, string> = { ...it.saved };
	const cost = it.cost ?? node.c?.find((c) => c.n === 'cost')?.t ?? '';
	// A Variable(min-max) price nobody picked is the lowest one, as in the engine's costText.
	const price = /^Variable\((\d+(?:\.\d+)?)-/.exec(cost)?.[1] ?? it.cost;
	if (price !== undefined) own.cost = price;
	if (!Object.keys(own).length) return node;
	return {
		...node,
		c: [
			...(node.c ?? []).filter((c) => !(c.n in own)),
			...Object.entries(own).map(([n, t]) => ({ n, t }))
		]
	};
}

/**
 * The settings the character uses in the new ruleset: its imported settings file, unless the
 * character is still being built with another method; else the ones it has, if they are known there.
 */
function settingsIn(doc: Character, to: RulesIndex): string {
	const records = to.bundle.files['settings.xml']?.settings ?? [];
	// Imported settings files are keyed by file name, built-in settings by guid.
	const file = records.find((r) => /\.xml$/i.test(r.id));
	if (file) {
		const method = file.node.c?.find((c) => c.n === 'buildmethod')?.t ?? 'Priority';
		if (doc.created || method === doc.buildMethod) return file.id;
	}
	const known = records.some((r) => r.id.toLowerCase() === doc.settings.toLowerCase());
	return known ? doc.settings : STOCK_SETTINGS;
}

/**
 * Link a character made with one ruleset to another.
 *
 * CHUMMER: this follows Character.cs: SettingsKey and loading a save with other data. Items keep
 * the price and weapon fields they had (see linkCharacter) and nothing is removed; what Chummer
 * reads from the record comes from the new ruleset. Chummer saves an item's XML with it, so one
 * the new data lacks goes on working; here it gets a copy of its record.
 */
export function relinkCharacter(input: Character, from: RulesIndex, to: RulesIndex): RelinkResult {
	const doc = structuredClone(input);
	const saved = new Map<string, XmlNodeJson>();
	visitItems(doc, (kind, it) => {
		const node = savedXml(it, recordFor(from, kind, it)?.node);
		if (it.id) {
			if (node) saved.set(it.id, node);
			// linkCharacter puts the copy back when the new ruleset has no record either.
			delete it.snapshot;
		} else if (recordFor(to, kind, it)) delete it.snapshot;
		// Metatypes and skills have no id of their own.
		else if (node && kind !== 'knowledgeSkill') it.snapshot = node;
	});
	const { unmatched } = linkCharacter(doc, to, (id) => saved.get(id));
	const settings = settingsIn(doc, to);
	if (settings !== doc.settings) {
		doc.settings = settings;
		if (!doc.created) doc.buildKarma = buildSettings(doc, to).buildKarma;
	}
	return { character: parseCharacter(doc), unmatched };
}

/** Items the ruleset has no record of, in the order linkCharacter reports them. */
export function unmatchedItems(doc: Character, rules: RulesIndex): UnmatchedItem[] {
	const out: UnmatchedItem[] = [];
	visitItems(doc, (kind, it) => {
		if (kind === 'knowledgeSkill' && !it.sourceId) return;
		if (!recordFor(rules, kind, it))
			out.push({ kind, name: it.name, id: it.id, sourceId: it.sourceId ?? '', source: it.source });
	});
	return out;
}

/** Items whose record is from a book the ruleset has turned off, as names by book code. */
export function itemsFromOffBooks(doc: Character, rules: RulesIndex): Record<string, string[]> {
	const out: Record<string, string[]> = {};
	visitItems(doc, (kind: ItemKind, it) => {
		const book = recordFor(rules, kind, it)?.source;
		if (!book || bookOn(rules, book)) return;
		const names = (out[book] ??= []);
		if (!names.includes(it.name)) names.push(it.name);
	});
	return out;
}
