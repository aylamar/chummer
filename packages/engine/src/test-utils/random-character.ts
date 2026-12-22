// SPDX-License-Identifier: GPL-3.0-or-later
// Test helper: builds a random character from a seed through the same commands the web app sends.
// Each step picks a record from the rules data and applies it; a command the engine refuses (a
// requirement not met, an attribute at its maximum) is skipped, so every result is a character
// a player could have built. Used by the property tests and, through the chum5 package, by the
// Chummer oracle, which loads the exports of these characters in Chummer.
import type { DataRecord, RulesIndex, XmlNodeJson } from '@chummer/data';
import { newCharacter, type AttributeName, type Character } from '../character.ts';
import { applyCommand, type Command } from '../commands.ts';

/** Mulberry32: a small, seedable generator, so a failing seed can be replayed. */
export function prng(seed: number) {
	let a = seed >>> 0;
	const next = () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
	const pick = <T>(list: readonly T[]): T | undefined =>
		list.length ? list[Math.floor(next() * list.length)] : undefined;
	return { next, int, pick };
}

export type Rng = ReturnType<typeof prng>;

const TALENTS = [
	'Mundane',
	'Magician',
	'Adept',
	'Mystic Adept',
	'Technomancer',
	'Aspected Magician'
];
const LETTERS = ['A', 'B', 'C', 'D', 'E'];
const BODY_AND_MIND: AttributeName[] = ['BOD', 'AGI', 'REA', 'STR', 'CHA', 'INT', 'LOG', 'WIL'];
const CATEGORIES = ['metatype', 'attributes', 'special', 'skills', 'resources'] as const;

const text = (n: XmlNodeJson | undefined, k: string) => n?.c?.find((c) => c.n === k)?.t;

/** Records of one section that a character can take: not hidden, with an id. */
function records(rules: RulesIndex, file: string, section: string): DataRecord[] {
	return (rules.bundle.files[file]?.[section] ?? []).filter(
		(r) => r.id && text(r.node as XmlNodeJson, 'hide') === undefined
	);
}

export interface RandomCharacterOptions {
	/** How many steps of each kind to try. */
	steps?: number;
	newId?: () => string;
}

/** The commands tried, in order, with the ones the engine accepted. */
export interface RandomBuild {
	doc: Character;
	applied: Command[];
	refused: number;
}

/**
 * A random character in creation mode (priority, sum-to-ten or point buy): metatype, priorities and talent, attributes,
 * skills, specializations, knowledge skills, qualities, magic or resonance, ware, weapons with
 * accessories, armor, gear, vehicles, a lifestyle and contacts.
 */
export function randomCharacter(
	seed: number,
	rules: RulesIndex,
	opts: RandomCharacterOptions = {}
): RandomBuild {
	const r = prng(seed);
	let n = 0;
	const newId = opts.newId ?? (() => `r${seed}-${++n}`);
	const ctx = { rules, newId };
	const steps = opts.steps ?? 4;
	const applied: Command[] = [];
	let refused = 0;
	const metatypes = records(rules, 'metatypes.xml', 'metatypes').filter(
		(m) => text(m.node as XmlNodeJson, 'category') === 'Metahuman'
	);
	const meta = r.pick(metatypes)!;
	// Mostly priority builds; a quarter point buy (karma only), some sum-to-ten.
	const roll = r.next();
	const method = roll < 0.25 ? 'Karma' : roll < 0.4 ? 'SumtoTen' : 'Priority';
	const karmaBuild = method === 'Karma';
	/** Attributes and skills are bought with points, or with karma in a point buy build. */
	const buy = (n: number) => (karmaBuild ? { karma: n } : { base: n });
	let doc = newCharacter({
		buildMethod: method,
		metatype: { name: meta.name, sourceId: meta.id.toLowerCase(), category: 'Metahuman' }
	});
	const tryCmd = (cmd: Command | undefined) => {
		if (!cmd) return false;
		try {
			doc = applyCommand(doc, cmd, ctx);
			applied.push(cmd);
			return true;
		} catch {
			refused++;
			return false;
		}
	};

	// Priorities: a shuffled A to E (sum-to-ten takes them as they come), then metatype and talent.
	// A point buy build takes its magic or resonance as a quality instead.
	const talent = r.pick(TALENTS)!;
	if (!karmaBuild) {
		const letters = [...LETTERS].sort(() => r.next() - 0.5);
		CATEGORIES.forEach((category, i) =>
			tryCmd({ type: 'setPriority', category, value: letters[i]! })
		);
	}
	tryCmd({ type: 'setMetatype', name: meta.name });
	if (talent !== 'Mundane')
		tryCmd(
			karmaBuild
				? { type: 'addItem', kind: 'quality', name: talent }
				: { type: 'setTalent', talent }
		);

	// Attributes: one at a time.
	for (let i = 0; i < 30; i++)
		tryCmd({ type: 'setAttribute', abbrev: r.pick(BODY_AND_MIND)!, ...buy(r.int(1, 5)) });
	if (r.next() < 0.5) tryCmd({ type: 'setAttribute', abbrev: 'EDG', ...buy(r.int(1, 3)) });
	if (karmaBuild && doc.magEnabled)
		tryCmd({ type: 'setAttribute', abbrev: 'MAG', karma: r.int(1, 5) });
	if (karmaBuild && doc.resEnabled)
		tryCmd({ type: 'setAttribute', abbrev: 'RES', karma: r.int(1, 5) });

	// Skills, a group, specializations and knowledge skills.
	const skills = records(rules, 'skills.xml', 'skills').filter(
		(s) => text(s.node as XmlNodeJson, 'exotic') !== 'True'
	);
	for (let i = 0; i < steps * 2; i++) {
		const s = r.pick(skills)!;
		if (tryCmd({ type: 'setSkill', name: s.name, ...buy(r.int(1, 6)) }) && r.next() < 0.3) {
			const spec = r.pick(
				(s.node as XmlNodeJson).c?.find((c) => c.n === 'specs')?.c?.map((c) => c.t ?? '') ?? []
			);
			if (spec) tryCmd({ type: 'addSpecialization', skill: s.name, name: spec });
		}
	}
	if (r.next() < 0.2) tryCmd({ type: 'setSkill', name: r.pick(skills)!.name, karma: r.int(1, 2) });
	const groups = (rules.bundle.files['skills.xml']?.skillgroups ?? []).map((g) => g.name);
	if (r.next() < 0.4) tryCmd({ type: 'setSkillGroup', name: r.pick(groups)!, ...buy(r.int(1, 3)) });
	for (const kind of ['Street', 'Academic', 'Professional', 'Interest', 'Language'])
		if (r.next() < 0.5) tryCmd({ type: 'addKnowledgeSkill', name: `${kind} ${seed}`, kind });
	for (const k of doc.knowledgeSkills)
		tryCmd({ type: 'setKnowledgeSkill', id: k.id, ...buy(r.int(1, 4)) });

	// Items of each kind, from the rules data.
	const add = (
		kind: Extract<Command, { type: 'addItem' }>['kind'],
		file: string,
		section: string,
		count: number,
		extra: Partial<Extract<Command, { type: 'addItem' }>> = {}
	) => {
		const list = records(rules, file, section);
		const added: string[] = [];
		for (let i = 0; i < count; i++) {
			const rec = r.pick(list);
			if (!rec) break;
			const before = new Set(collectIds(doc));
			const rating = Number(text(rec.node as XmlNodeJson, 'rating') ?? 0);
			if (
				tryCmd({
					type: 'addItem',
					kind,
					name: rec.name,
					sourceId: rec.id.toLowerCase(),
					...(rating > 0 ? { rating: r.int(1, Math.min(rating, 6)) } : {}),
					...extra
				})
			)
				added.push(...collectIds(doc).filter((id) => !before.has(id)));
		}
		return added;
	};
	add('quality', 'qualities.xml', 'qualities', steps);
	if (doc.magEnabled) {
		add('spell', 'spells.xml', 'spells', steps);
		const traditions = records(rules, 'traditions.xml', 'traditions');
		tryCmd({ type: 'setTradition', name: r.pick(traditions)!.name });
	}
	if (doc.adept) add('power', 'powers.xml', 'powers', steps);
	if (doc.resEnabled) add('complexForm', 'complexforms.xml', 'complexforms', steps);
	add('cyberware', 'cyberware.xml', 'cyberwares', r.int(0, steps), { grade: 'Standard' });
	add('bioware', 'bioware.xml', 'biowares', r.int(0, 2), { grade: 'Standard' });
	const weapons = add('weapon', 'weapons.xml', 'weapons', steps);
	for (const parentId of weapons.slice(0, 2))
		add('accessory', 'weapons.xml', 'accessories', 1, { parentId });
	add('armor', 'armor.xml', 'armors', r.int(1, 2));
	add('gear', 'gear.xml', 'gears', steps);
	add('vehicle', 'vehicles.xml', 'vehicles', r.int(0, 2));
	add('lifestyle', 'lifestyles.xml', 'lifestyles', 1);
	for (let i = 0; i < r.int(1, 3); i++)
		tryCmd({
			type: 'addContact',
			name: `Contact ${i + 1}`,
			connection: r.int(1, 6),
			loyalty: r.int(1, 6)
		});
	if (r.next() < 0.5) tryCmd({ type: 'setNuyenKarma', karma: r.int(1, 10) });
	return { doc, applied, refused };
}

/** Ids of every item in the document, nested ones included. */
function collectIds(doc: Character): string[] {
	const ids: string[] = [];
	const walk = (v: unknown) => {
		if (Array.isArray(v)) v.forEach(walk);
		else if (v && typeof v === 'object') {
			const o = v as Record<string, unknown>;
			if (typeof o.id === 'string' && typeof o.name === 'string') ids.push(o.id);
			Object.values(o).forEach(walk);
		}
	};
	walk(doc);
	return ids;
}
