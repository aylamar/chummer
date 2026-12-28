// SPDX-License-Identifier: GPL-3.0-or-later
// Pure helpers for the rules data browser.
import type { DataRecord, RulesBundle, XmlNodeJson } from '@chummer/data';
import {
	formatAvailability,
	parseAvailability,
	processFixedValues,
	tryEvaluate
} from '@chummer/expr';
import { formatNumber } from './numbers.ts';

const LABELS: Record<string, string> = {
	'armor.xml': 'Armor',
	'bioware.xml': 'Bioware',
	'complexforms.xml': 'Complex forms',
	'contacts.xml': 'Contacts',
	'critterpowers.xml': 'Critter powers',
	'critters.xml': 'Critters',
	'cyberware.xml': 'Cyberware',
	'drugcomponents.xml': 'Drug components',
	'drugs.xml': 'Drugs',
	'echoes.xml': 'Echoes',
	'gear.xml': 'Gear',
	'lifemodules.xml': 'Life modules',
	'lifestyles.xml': 'Lifestyles',
	'martialarts.xml': 'Martial arts',
	'mentors.xml': 'Mentor spirits',
	'metamagic.xml': 'Metamagic',
	'metatypes.xml': 'Metatypes',
	'paragons.xml': 'Paragons',
	'powers.xml': 'Adept powers',
	'programs.xml': 'Programs',
	'qualities.xml': 'Qualities',
	'qualitylevels.xml': 'Quality levels',
	'skills.xml': 'Skills',
	'spells.xml': 'Spells',
	'spiritpowers.xml': 'Spirit powers',
	'streams.xml': 'Streams',
	'traditions.xml': 'Traditions',
	'vehicles.xml': 'Vehicles and drones',
	'vessels.xml': 'Vessels',
	'weapons.xml': 'Weapons'
};

/** A readable name for a data file. */
export function fileLabel(file: string): string {
	const known = LABELS[file];
	if (known) return known;
	const base = file.replace(/\.xml$/, '').replace(/[_-]+/g, ' ');
	return base.charAt(0).toUpperCase() + base.slice(1);
}

export interface FileEntry {
	file: string;
	label: string;
	/** The section with the most records, which is what people browse. */
	section: string;
	count: number;
}

/** Files that hold records worth browsing, sorted by label. */
export function browsableFiles(bundle: RulesBundle): FileEntry[] {
	const out: FileEntry[] = [];
	for (const [file, sections] of Object.entries(bundle.files)) {
		let best = '';
		let count = 0;
		for (const [section, records] of Object.entries(sections)) {
			// Only sections of named records with ids are browsable; plain lists (categories) are not.
			const named = records.filter((r) => r.id && r.name).length;
			if (named > count) {
				best = section;
				count = named;
			}
		}
		if (count > 0) out.push({ file, label: fileLabel(file), section: best, count });
	}
	return out.sort((a, b) => a.label.localeCompare(b.label));
}

export interface RecordFilter {
	query?: string;
	category?: string;
	source?: string;
}

export function filterRecords(records: DataRecord[], f: RecordFilter): DataRecord[] {
	const q = f.query?.trim().toLowerCase();
	return records.filter(
		(r) =>
			(!q || r.name.toLowerCase().includes(q)) &&
			(!f.category || r.category === f.category) &&
			(!f.source || r.source === f.source)
	);
}

/** Distinct values of a field, sorted. */
export function distinct(records: DataRecord[], key: 'category' | 'source'): string[] {
	return [...new Set(records.map((r) => r[key]).filter((v): v is string => !!v))].sort();
}

/** The highest rating a record can have, from <rating> or <maxrating>; 0 when unrated. */
export function maxRating(node: XmlNodeJson): number {
	for (const name of ['rating', 'maxrating']) {
		const t = node.c?.find((c) => c.n === name)?.t;
		const n = t ? Number(t) : NaN;
		if (Number.isFinite(n) && n > 0) return n;
	}
	return 0;
}

/** Evaluate a cost expression at a rating, as Chummer shows it; unevaluable text is returned as is. */
export function costAt(expr: string, rating: number): string {
	const fixed = processFixedValues(expr, rating);
	if (/^Variable|^\*$/.test(fixed)) return fixed;
	const n = tryEvaluate(fixed, { Rating: rating });
	return n === undefined ? fixed : formatNumber(n);
}

export const availAt = (expr: string, rating: number): string =>
	formatAvailability(parseAvailability(expr, rating));

export interface FieldRow {
	name: string;
	value: string;
	/** True when the value was evaluated from an expression. */
	evaluated?: boolean;
	/** Nested XML, shown as code. */
	nested?: boolean;
}

const HIDDEN = new Set(['id', 'name', 'source', 'page']);

function compactXml(n: XmlNodeJson, indent = ''): string {
	const attrs = Object.entries(n.a ?? {})
		.map(([k, v]) => ` ${k}="${v}"`)
		.join('');
	if (!n.c?.length) return `${indent}<${n.n}${attrs}${n.t ? `>${n.t}</${n.n}>` : ' />'}`;
	const inner = n.c.map((c) => compactXml(c, indent + '  ')).join('\n');
	return `${indent}<${n.n}${attrs}>\n${inner}\n${indent}</${n.n}>`;
}

/** Rows for the detail view, with cost and availability evaluated at `rating`. */
export function recordFields(node: XmlNodeJson, rating: number): FieldRow[] {
	const rows: FieldRow[] = [];
	for (const c of node.c ?? []) {
		if (HIDDEN.has(c.n)) continue;
		if (c.c?.length) {
			rows.push({ name: c.n, value: c.c.map((x) => compactXml(x)).join('\n'), nested: true });
			continue;
		}
		const raw = c.t ?? '';
		if (c.n === 'cost' && raw) {
			const v = costAt(raw, rating);
			rows.push({ name: c.n, value: v, evaluated: v !== raw });
		} else if (c.n === 'avail' && raw) {
			const v = availAt(raw, rating);
			rows.push({ name: c.n, value: v, evaluated: v !== raw });
		} else rows.push({ name: c.n, value: raw });
	}
	return rows;
}
