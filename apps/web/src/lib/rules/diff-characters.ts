// SPDX-License-Identifier: GPL-3.0-or-later
// Says what differs between two versions of a character, for the history: "Pistols +1", "Added
// Medkit", "Karma left: 12 → 2". It reads the documents alone, which hold choices rather than
// totals, so attributes and skills show the points gained or lost.
import { balances, HOUSE_RULES, type Character } from '@chummer/engine';
import { ATTRIBUTE_NAMES } from '#lib/components/attribute-names.ts';
import { formatNumber, nuyen } from './numbers.ts';

export interface ChangeGroup {
	title: string;
	changes: string[];
}

type Scalar = string | number | boolean;
type Json = Record<string, unknown>;

/** Lists of things with an id, by the heading their changes go under. */
const ITEM_LISTS = [
	['qualities', 'Qualities'],
	['spells', 'Magic and Resonance'],
	['powers', 'Magic and Resonance'],
	['complexForms', 'Magic and Resonance'],
	['aiPrograms', 'Magic and Resonance'],
	['critterPowers', 'Magic and Resonance'],
	['metamagics', 'Magic and Resonance'],
	['arts', 'Magic and Resonance'],
	['enhancements', 'Magic and Resonance'],
	['initiationGrades', 'Magic and Resonance'],
	['spirits', 'Magic and Resonance'],
	['mentorSpirits', 'Magic and Resonance'],
	['stackedFoci', 'Magic and Resonance'],
	['martialArts', 'Martial arts'],
	['cyberware', 'Cyberware and bioware'],
	['armor', 'Gear'],
	['weapons', 'Gear'],
	['gear', 'Gear'],
	['drugs', 'Gear'],
	['vehicles', 'Vehicles'],
	['lifestyles', 'Lifestyles'],
	['wishlist', 'Wishlist'],
	['contacts', 'Contacts'],
	['limitModifiers', 'Effects'],
	['customImprovements', 'Effects'],
	['calendar', 'Calendar']
] as const satisfies readonly (readonly [keyof Character, string])[];

/** Item fields worth showing the old and new value of. Others only say that the item changed. */
const FIELDS: Partial<Record<string, string>> = {
	rating: 'rating',
	qty: 'quantity',
	rounds: 'rounds loaded',
	location: 'location',
	grade: 'grade',
	equipped: 'equipped',
	wirelessOn: 'wireless',
	bonded: 'bonded',
	force: 'Force',
	services: 'services',
	connection: 'Connection',
	loyalty: 'Loyalty',
	role: 'role',
	about: 'details',
	campaignContact: 'campaign contact',
	months: 'months paid',
	planned: 'in the plan',
	bonus: 'bonus',
	value: 'value',
	enabled: 'on',
	active: 'active',
	physicalCMFilled: 'damage',
	matrixCMFilled: 'Matrix damage',
	notes: 'notes'
};

const IDENTITY: Partial<Record<string, string>> = {
	playerName: 'Player name',
	primaryArm: 'Primary arm'
};

/** Single fields of the document. */
const NUMBERS = [
	['buildKarma', 'Karma to build with'],
	['sumToTen', 'Sum-to-Ten total'],
	['nuyenBP', 'Karma spent on nuyen'],
	['magSplitAdept', 'Power points'],
	['streetCred', 'Street Cred'],
	['notoriety', 'Notoriety'],
	['publicAwareness', 'Public Awareness'],
	['burntStreetCred', 'Burnt Street Cred'],
	['burnedEdge', 'Burned Edge']
] as const satisfies readonly (readonly [keyof Character, string])[];

const LONGEST_VALUE = 60;

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null;
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const signed = (n: number) => `${n > 0 ? '+' : '-'}${formatNumber(Math.abs(n))}`;

function show(v: Scalar | undefined): string {
	if (typeof v === 'boolean') return v ? 'yes' : 'no';
	if (typeof v === 'number') return formatNumber(v);
	return v?.trim() || 'none';
}

/** "Rating: 1 → 2", or only that it changed when a value is too long to show. */
function fromTo(label: string, before: Scalar | undefined, after: Scalar | undefined): string {
	const [a, b] = [show(before), show(after)];
	if (a.length > LONGEST_VALUE || b.length > LONGEST_VALUE || /\n/.test(a + b))
		return `${label} changed`;
	return `${label}: ${a} → ${b}`;
}

interface Item {
	name: string;
	parent?: string;
	/** Its own values by path, without those of items inside it. */
	own: Map<string, Scalar>;
}

function itemName(o: Json): string {
	const name =
		text(o.name) ||
		(typeof o.week === 'number' ? `Week ${o.week}` : '') ||
		(Array.isArray(o.gearIds) ? 'Stacked focus' : '') ||
		(typeof o.grade === 'number' ? `Grade ${o.grade}` : '') ||
		text(o.role) ||
		'Unnamed';
	const extra = text(o.extra);
	return extra && extra !== name ? `${name} (${extra})` : name;
}

/** Every item in a list, and the items inside them, by id. */
function itemsOf(list: unknown): Map<string, Item> {
	const out = new Map<string, Item>();
	const visit = (value: unknown, path: string, owner?: { id: string; item: Item }) => {
		if (Array.isArray(value)) value.forEach((v, i) => visit(v, `${path}.${i}`, owner));
		else if (isObject(value)) {
			let holder = owner;
			let at = path;
			if (typeof value.id === 'string' && value.id && !out.has(value.id)) {
				holder = {
					id: value.id,
					item: { name: itemName(value), parent: owner?.id, own: new Map() }
				};
				out.set(value.id, holder.item);
				at = '';
			}
			for (const [k, v] of Object.entries(value)) visit(v, at ? `${at}.${k}` : k, holder);
		} else if (value !== undefined && value !== null) owner?.item.own.set(path, value as Scalar);
	};
	visit(list, '');
	return out;
}

function itemChanges(before: unknown, after: unknown): string[] {
	const [a, b] = [itemsOf(before), itemsOf(after)];
	const out: string[] = [];
	const inside = (item: Item, all: Map<string, Item>) =>
		item.parent ? ` (${all.get(item.parent)!.name})` : '';
	// Things that came or went with the item they are in go without saying.
	for (const [id, item] of b)
		if (!a.has(id) && !(item.parent && !a.has(item.parent)))
			out.push(`Added ${item.name}${inside(item, b)}`);
	for (const [id, item] of a)
		if (!b.has(id) && !(item.parent && !b.has(item.parent)))
			out.push(`Removed ${item.name}${inside(item, a)}`);
	for (const [id, now] of b) {
		const was = a.get(id);
		if (!was) continue;
		if (was.name !== now.name) out.push(`${was.name} is now ${now.name}`);
		if (was.parent !== now.parent) out.push(`Moved ${now.name}${inside(now, b)}`);
		let other = false;
		for (const key of new Set([...was.own.keys(), ...now.own.keys()])) {
			const [x, y] = [was.own.get(key), now.own.get(key)];
			// Its name is told above; an empty text is the same as none.
			if (x === y || (!x && !y && typeof x !== 'number' && typeof y !== 'number')) continue;
			if (key === 'name' || key === 'extra') continue;
			const label = FIELDS[key.slice(key.lastIndexOf('.') + 1)];
			if (label === 'notes') out.push(`${now.name}: notes changed`);
			else if (label) out.push(fromTo(`${now.name}, ${label}`, x, y));
			else other = true;
		}
		if (other) out.push(`Changed ${now.name}`);
	}
	return out;
}

interface Trained {
	name: string;
	base: number;
	karma: number;
	specializations?: { name: string }[];
}

/** Points and specializations of skills or groups, matched by `key`. */
function skillChanges<T extends Trained>(
	before: T[],
	after: T[],
	key: (s: T) => string,
	/** Whether having the skill at all is a choice, as it is for knowledge skills. */
	listed: boolean,
	name: (s: T) => string = (s) => s.name
): string[] {
	const out: string[] = [];
	const [a, b] = [new Map(before.map((s) => [key(s), s])), new Map(after.map((s) => [key(s), s]))];
	for (const id of new Set([...a.keys(), ...b.keys()])) {
		const [was, now] = [a.get(id), b.get(id)];
		const label = name((now ?? was)!);
		if (listed && !was) out.push(`Added ${label}`);
		else if (listed && !now) {
			out.push(`Removed ${label}`);
			continue;
		}
		const points = (s?: T) => (s ? s.base + s.karma : 0);
		const diff = points(now) - points(was);
		if (diff) out.push(`${label} ${signed(diff)}`);
		const specs = (s?: T) => (s?.specializations ?? []).map((x) => x.name);
		for (const s of missing(specs(now), specs(was))) out.push(`Added ${label} (${s})`);
		for (const s of missing(specs(was), specs(now))) out.push(`Removed ${label} (${s})`);
	}
	return out;
}

/** The entries of `list` that `from` lacks, counting repeats. */
function missing(list: string[], from: string[]): string[] {
	const left = [...from];
	return list.filter((x) => {
		const i = left.indexOf(x);
		if (i >= 0) left.splice(i, 1);
		return i < 0;
	});
}

function money(before: Character, after: Character): string[] {
	const out: string[] = [];
	const log = (c: Character) => c.expenses.map((e) => JSON.stringify(e));
	const [came, went] = [missing(log(after), log(before)), missing(log(before), log(after))];
	if (!came.length && !went.length) return out;
	const [a, b] = [balances(before), balances(after)];
	if (a.karma !== b.karma) out.push(fromTo('Karma left', a.karma, b.karma));
	if (a.nuyen !== b.nuyen) out.push(`Nuyen left: ${nuyen(a.nuyen)} → ${nuyen(b.nuyen)}`);
	const line = (json: string) => {
		const e = JSON.parse(json) as Character['expenses'][number];
		const amount = `${signed(e.amount)}${e.type === 'Karma' ? ' karma' : '¥'}`;
		return `${e.reason.trim() || 'No reason'} (${amount})`;
	};
	for (const e of came) out.push(`Logged ${line(e)}`);
	for (const e of went) out.push(`Took out of the log: ${line(e)}`);
	return out;
}

/** Things named by the id of an item elsewhere on the character, such as what is sustained. */
function linkChanges(
	before: Character,
	after: Character,
	ids: (c: Character) => string[],
	came: string,
	went: string
): string[] {
	const names = (c: Character) =>
		itemsOf([c.gear, c.spells, c.complexForms, c.critterPowers, c.stackedFoci]);
	const [a, b] = [ids(before), ids(after)];
	const [added, removed] = [missing(b, a), missing(a, b)];
	if (!added.length && !removed.length) return [];
	const [was, now] = [names(before), names(after)];
	const name = (id: string) => (now.get(id) ?? was.get(id))?.name ?? 'an item';
	return [
		...added.map((id) => `${came} ${name(id)}`),
		...removed.map((id) => `${went} ${name(id)}`)
	];
}

function basics(before: Character, after: Character): string[] {
	const out: string[] = [];
	const field = (label: string, a: Scalar | undefined, b: Scalar | undefined) => {
		if ((a ?? '') !== (b ?? '')) out.push(fromTo(label, a, b));
	};
	const mode = (c: Character) => (c.created ? 'career' : 'creation');
	field('Mode', mode(before), mode(after));
	const metatype = (c: Character) => c.metatype.metavariant?.name ?? c.metatype.name;
	field('Metatype', metatype(before), metatype(after));
	for (const [k, label] of [
		['metatype', 'Metatype priority'],
		['attributes', 'Attributes priority'],
		['special', 'Magic or Resonance priority'],
		['skills', 'Skills priority'],
		['resources', 'Resources priority'],
		['talent', 'Talent']
	] as const)
		field(label, before.priorities?.[k], after.priorities?.[k]);
	for (const [k, label] of NUMBERS) field(label, before[k], after[k]);
	field('Staying at', before.stayingAt, after.stayingAt);
	field('Tradition', before.tradition?.name, after.tradition?.name);
	if (before.settings !== after.settings) out.push('Gameplay option changed');
	for (const key of new Set([
		...Object.keys(before.houseRules),
		...Object.keys(after.houseRules)
	])) {
		const label = HOUSE_RULES.find((r) => r.key === key)?.label ?? key;
		const value = (c: Character) => c.houseRules[key] ?? 'not set';
		if (value(before) !== value(after))
			out.push(fromTo(`House rule “${label}”`, value(before), value(after)));
	}
	return out;
}

/** Every difference between two versions, under headings. Empty when they are the same. */
export function diffCharacters(before: Character, after: Character): ChangeGroup[] {
	const groups = new Map<string, string[]>();
	const add = (title: string, changes: string[]) => {
		if (changes.length) groups.set(title, [...(groups.get(title) ?? []), ...changes]);
	};
	add('Character', basics(before, after));
	add(
		'Profile',
		(Object.keys(after.identity) as (keyof Character['identity'])[])
			.filter((k) => before.identity[k] !== after.identity[k])
			.map((k) => fromTo(IDENTITY[k] ?? capital(k), before.identity[k], after.identity[k]))
	);
	add(
		'Damage and Edge',
		(
			[
				['physical', 'Physical damage'],
				['stun', 'Stun damage'],
				['edge', 'Edge spent']
			] as const
		)
			.filter(([k]) => before.condition[k] !== after.condition[k])
			.map(([k, label]) => fromTo(label, before.condition[k], after.condition[k]))
	);
	add('Karma and nuyen', money(before, after));
	const attributes = (c: Character) =>
		Object.entries(c.attributes).map(([name, a]) => ({ name, base: a.base, karma: a.karma }));
	add(
		'Attributes',
		skillChanges(
			attributes(before),
			attributes(after),
			(a) => a.name,
			false,
			(a) => ATTRIBUTE_NAMES[a.name] ?? a.name
		)
	);
	add('Skills', [
		...skillChanges(before.skills, after.skills, (s) => `${s.sourceId} ${s.name}`, false),
		...skillChanges(
			before.skillGroups,
			after.skillGroups,
			(s) => s.name,
			false,
			(s) => `${s.name} group`
		),
		...skillChanges(before.knowledgeSkills, after.knowledgeSkills, (s) => s.id, true)
	]);
	for (const [key, title] of ITEM_LISTS) add(title, itemChanges(before[key], after[key]));
	add(
		'Magic and Resonance',
		linkChanges(before, after, (c) => c.foci.map((f) => f.gearId), 'Bonded', 'Unbonded')
	);
	add(
		'Effects',
		linkChanges(
			before,
			after,
			(c) => c.sustained.map((s) => s.objectId),
			'Sustaining',
			'Stopped sustaining'
		)
	);
	for (const k of ['gear', 'armor', 'weapons', 'vehicles'] as const) {
		const [a, b] = [before.locations[k], after.locations[k]];
		add('Gear', [
			...missing(b, a).map((l) => `Added the location ${l}`),
			...missing(a, b).map((l) => `Removed the location ${l}`)
		]);
	}
	// Never claim that nothing changed when something did.
	if (!groups.size && JSON.stringify(before) !== JSON.stringify(after))
		add('Character', ['Other details changed']);
	return [...groups].map(([title, changes]) => ({ title, changes }));
}
