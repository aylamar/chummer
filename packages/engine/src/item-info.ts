// SPDX-License-Identifier: GPL-3.0-or-later
// What the app can tell about an item from its data record: what it does in plain English, the
// fields that spells, drugs and the like are read by, and the few notes the data carries. Chummer
// has no rules text, so an item whose effect is not a bonus has none of these.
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
import type { Character, Cyberware, Gear, Weapon } from './character.ts';
import { describeBonus, describeEffects, spellRange, type DescribeOptions } from './describe.ts';
import { spellName, type Sheet } from './sheet.ts';

export interface RecordInfo {
	/** What it does, one line for each effect. */
	effects: string[];
	/** Named values, such as a spell's range and Drain. */
	stats: { label: string; value: string }[];
	/** Text the data itself carries: mentor spirit advantages and some notes. */
	texts: { label: string; text: string }[];
}

const DAMAGE: Record<string, string> = { P: 'Physical', S: 'Stun' };
const TYPES: Record<string, string> = { P: 'Physical', M: 'Mana' };
const DURATIONS: Record<string, string> = {
	I: 'Instant',
	S: 'Sustained',
	P: 'Permanent',
	E: 'Extended'
};

/** "F-1" as "Force - 1", "L+0" as "Level". */
function drainText(dv: string): string {
	const m = /^([FL])\s*(?:([+-])\s*(\d+))?$/.exec(dv.trim());
	if (!m) return dv;
	const base = m[1] === 'F' ? 'Force' : 'Level';
	return m[2] && m[3] !== '0' ? `${base} ${m[2]} ${m[3]}` : base;
}

const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
/** Seconds in the largest unit that fits evenly. A combat turn is 3 seconds. */
function unitOf(seconds: number): [size: number, name: string] {
	for (const u of [
		[86400, 'day'],
		[3600, 'hour'],
		[60, 'minute'],
		[3, 'combat turn']
	] as const)
		if (seconds >= u[0] && seconds % u[0] === 0) return [u[0], u[1]];
	return [1, 'second'];
}
const timeText = (seconds: number) => {
	const [size, name] = unitOf(seconds);
	return count(seconds / size, name);
};

/** A drug's duration, a formula in seconds, as text; undefined when it has another shape. */
export function drugDuration(formula: string): string | undefined {
	const f = formula.replace(/\s+/g, '');
	if (/^\d+$/.test(f)) return Number(f) ? timeText(Number(f)) : undefined;
	const plain = /^\{(D6|BOD)\}\*(\d+)$/.exec(f);
	if (plain) {
		const seconds = Number(plain[2]);
		const what = plain[1] === 'D6' ? '1D6' : 'Body';
		const [size, name] = unitOf(seconds);
		return size === seconds ? `${what} ${name}s` : `${what} x ${timeText(seconds)}`;
	}
	// (((12-{BOD})>=1)*(12-{BOD})+((12-{BOD})<1)*1)*3600: 12 - Body hours, at least 1.
	const atLeast = /^\(\(\((\d+)-\{BOD\}\)>=(\d+)\)\*.*\*(\d+)$/.exec(f);
	const less = atLeast ?? /^\((\d+)-\{BOD\}\)()\*(\d+)$/.exec(f);
	if (!less) return undefined;
	const [, name] = unitOf(Number(less[3]));
	return `${less[1]} - Body ${name}s${less[2] ? ` (at least ${less[2]})` : ''}`;
}

function recordStats(kind: ItemKind | undefined, node: XmlNodeJson): RecordInfo['stats'] {
	const out: RecordInfo['stats'] = [];
	const add = (label: string, value: string | undefined) => {
		if (value && value !== '0' && value !== '-') out.push({ label, value });
	};
	const get = (name: string) => textOf(node, name)?.trim();
	const mapped = (name: string, names: Record<string, string>) => {
		const v = get(name);
		return v && (names[v] ?? v);
	};
	switch (kind) {
		case 'spell': {
			const damage = mapped('damage', DAMAGE);
			const elements = get('elements');
			add('Category', get('category'));
			add('Type', mapped('type', TYPES));
			add('Range', spellRange(get('range') ?? ''));
			add('Damage', damage && elements ? `${damage} (${elements.toLowerCase()})` : damage);
			add('Duration', mapped('duration', DURATIONS));
			add('Drain', drainText(get('dv') ?? ''));
			add('Descriptors', get('descriptor'));
			break;
		}
		case 'complexForm':
			add('Target', get('target'));
			add('Duration', mapped('duration', DURATIONS));
			add('Fading', drainText(get('fv') ?? ''));
			break;
		case 'critterPower':
			add('Type', mapped('type', TYPES));
			add('Action', get('action'));
			add('Range', spellRange(get('range') ?? ''));
			add('Duration', get('duration'));
			break;
		case 'power':
			add('Activation', get('action'));
			add('Power points', get('points'));
			break;
		case 'drug': {
			const speed = get('speed');
			add('Taken by', get('vectors')?.split(',').join(', '));
			add('Starts', speed === '0' ? 'Immediately' : speed && `After ${timeText(Number(speed))}`);
			add('Lasts', drugDuration(get('duration') ?? ''));
			add('Addiction', get('addictiontype'));
			add('Addiction rating', get('rating'));
			add('Addiction threshold', get('threshold'));
			break;
		}
		case 'weapon':
			add('Damage', get('damage')?.replace(/[{}]/g, ''));
			add('AP', get('ap'));
			add('Accuracy', get('accuracy'));
			add('Mode', get('mode'));
			add('Reach', get('reach'));
			add('Recoil compensation', get('rc'));
			add('Ammo', get('ammo'));
			break;
		case 'accessory':
			add('Mount', get('mount')?.split('/').join(' or '));
			add('Accuracy', get('accuracy'));
			add('Damage', get('damage'));
			add('AP', get('ap'));
			add('Reach', get('reach'));
			add('Recoil compensation', get('rc'));
			add('Concealability', get('conceal'));
			break;
		case 'armor':
		case 'armorMod':
			add('Armor', get('armor'));
			break;
	}
	return out;
}

const TEXTS = [
	['advantage', 'Advantage'],
	['disadvantage', 'Disadvantage'],
	['notes', 'Note']
] as const;

/** The kind of item a data file and section hold, for the fields worth naming. */
const SECTION_KINDS: Record<string, ItemKind> = {
	'spells.xml|spells': 'spell',
	'complexforms.xml|complexforms': 'complexForm',
	'critterpowers.xml|powers': 'critterPower',
	'powers.xml|powers': 'power',
	'drugs.xml|drugs': 'drug',
	'weapons.xml|weapons': 'weapon',
	'weapons.xml|accessories': 'accessory',
	'armor.xml|armors': 'armor',
	'armor.xml|mods': 'armorMod'
};
export const kindOfSection = (file: string, section: string): ItemKind | undefined =>
	SECTION_KINDS[`${file}|${section}`];

/** What a data record does. */
export function recordInfo(
	node: XmlNodeJson | undefined,
	kind: ItemKind | undefined,
	o: DescribeOptions = {}
): RecordInfo {
	if (!node) return { effects: [], stats: [], texts: [] };
	const maxRating =
		o.maxRating ??
		(numberOf(node, 'rating') ||
			numberOf(node, 'maxrating') ||
			numberOf(node, 'maxlevels') ||
			undefined);
	return {
		effects: describeEffects(node, { ...o, maxRating }),
		stats: recordStats(kind, node),
		texts: TEXTS.flatMap(([field, label]) => {
			const text = textOf(node, field)?.trim();
			return text ? [{ label, text }] : [];
		})
	};
}

/** The rest of the options come from the ruleset: names of records given by id. */
export const namesFrom = (rules: RulesIndex): Pick<DescribeOptions, 'nameOf'> => ({
	nameOf: (file, id) => rules.nameById(file, id)
});

/**
 * What a record does. Drugs are sold as gear, but only the record with the same id in drugs.xml
 * says what they do.
 */
function infoOf(
	node: XmlNodeJson | undefined,
	kind: ItemKind,
	rules: RulesIndex,
	o: DescribeOptions = {}
): RecordInfo {
	const id = kind === 'gear' ? textOf(node, 'id') : undefined;
	const drug = id ? rules.find('drug', id, '')?.node : undefined;
	return recordInfo(drug ?? node, drug ? 'drug' : kind, { ...namesFrom(rules), ...o });
}

/** An item of a character and what it does. */
export interface ItemInfo extends RecordInfo {
	name: string;
	/** The data record, which descriptions written by users belong to. */
	record?: RecordRef;
	/** The book's name, or its code when the ruleset does not know it. */
	book?: string;
	page?: string;
	/** Ids of the things fitted to it, such as armor mods and accessories. */
	parts?: string[];
}

/** Names a data record: ids alone repeat between files. */
export interface RecordRef {
	file: string;
	id: string;
}

interface Item {
	id: string;
	sourceId?: string;
	name: string;
	extra?: string;
	source?: string;
	page?: string;
	snapshot?: unknown;
}

/** What every item on the sheet does, by the item's id. */
export function characterItemInfo(
	doc: Character,
	rules: RulesIndex,
	sheet?: Pick<Sheet, 'critterPowers' | 'magic'>
): Record<string, ItemInfo> {
	const out: Record<string, ItemInfo> = {};
	const books = new Map(rules.bundle.books.map((b) => [b.code, b.name]));
	const add = (
		kind: ItemKind,
		it: Item,
		o: { rating?: number; parts?: Item[]; id?: string } = {}
	): ItemInfo => {
		const place = rules.place(kind, it.sourceId ?? '', it.name);
		const node = place?.record.node ?? (it.snapshot as XmlNodeJson | undefined);
		const source = it.source || textOf(node, 'source');
		const parts = (o.parts ?? []).map((p) => p.id);
		const info: ItemInfo = {
			name: it.name,
			...infoOf(node, kind, rules, { rating: o.rating ?? 1, extra: it.extra })
		};
		if (place?.record.id) info.record = { file: place.file, id: place.record.id.toLowerCase() };
		if (source) info.book = books.get(source) ?? source;
		const page = it.page || textOf(node, 'page');
		if (page) info.page = page;
		if (parts.length) info.parts = parts;
		return (out[o.id ?? it.id] = info);
	};
	const gear = (list: readonly Gear[]) => {
		for (const g of list) {
			add('gear', g, { rating: g.rating });
			gear(g.children);
		}
	};
	const ware = (list: readonly Cyberware[]) => {
		for (const w of list) {
			add(w.kind === 'Bioware' ? 'bioware' : 'cyberware', w, { rating: w.rating });
			ware(w.children);
			gear(w.gear);
		}
	};
	const weapons = (list: readonly Weapon[]) => {
		for (const w of list) {
			add('weapon', w, { parts: [...w.accessories, ...w.underbarrel] });
			for (const a of w.accessories) {
				add('accessory', a, { rating: a.rating });
				gear(a.gear);
			}
			weapons(w.underbarrel);
		}
	};
	for (const q of doc.qualities) add('quality', q);
	for (const s of doc.spells) add('spell', s).name = spellName(s);
	for (const p of doc.powers) add('power', p, { rating: p.rating });
	for (const c of doc.complexForms) add('complexForm', c);
	for (const c of doc.critterPowers) add('critterPower', c, { rating: c.rating });
	for (const m of doc.metamagics) add(m.kind === 'Echo' ? 'echo' : 'metamagic', m);
	for (const a of doc.armor) {
		add('armor', a, { rating: a.rating, parts: [...a.mods, ...a.gear] });
		for (const m of a.mods) {
			add('armorMod', m, { rating: m.rating });
			gear(m.gear);
		}
		gear(a.gear);
	}
	weapons(doc.weapons);
	ware(doc.cyberware);
	gear(doc.gear);
	for (const v of doc.vehicles) {
		add('vehicle', v, { parts: [...v.mods, ...v.weaponMounts, ...v.gear] });
		for (const m of v.mods) add('vehicleMod', m, { rating: m.rating });
		for (const m of v.weaponMounts) add('weaponMount', m);
		gear(v.gear);
	}
	const mentor = doc.mentorSpirits[0];
	if (mentor) {
		const info = add('mentorSpirit', mentor, { id: MENTOR_INFO });
		const choices = childNodes(
			childNode(rules.find('mentorSpirit', mentor.sourceId, mentor.name)?.node, 'choices'),
			'choice'
		);
		// The choices taken are bonuses of the mentor too.
		for (const c of choices)
			if (Object.values(mentor.choices ?? {}).includes(nodeText(childNode(c, 'name'))))
				info.effects.push(
					...describeBonus(childNode(c, 'bonus'), { ...namesFrom(rules), extra: mentor.extra })
				);
	}
	if (doc.tradition) add('tradition', { ...doc.tradition, id: TRADITION_INFO });
	// Powers and metamagics that other items give are on the sheet but not in the document.
	for (const c of sheet?.critterPowers ?? [])
		if (!out[c.id]) add('critterPower', c, { rating: c.rating });
	for (const m of sheet?.magic?.metamagics ?? []) if (!out[m.id]) add('metamagic', m);
	return out;
}

/** Keys of the character's mentor spirit and tradition, which the sheet shows by name only. */
export const MENTOR_INFO = 'mentor';
export const TRADITION_INFO = 'tradition';

/** The first effects of a record on one line, for lists. */
export function effectSummary(record: DataRecord, kind: ItemKind, rules: RulesIndex): string {
	return infoOf(record.node, kind, rules).effects.join('. ');
}
