// SPDX-License-Identifier: GPL-3.0-or-later
// Collect the improvements of a character document: run the bonus of every item that applies.
// Port of the way Chummer recreates improvements when it loads a character
// (Chummer/Backend/Characters/Character.cs: the Create calls of each item, and
// ImprovementManager.CreateImprovements).
import { adeptPowers } from './adept-powers.ts';
import { customImprovements } from './effects.ts';
import { drugImprovements } from './drugs.ts';
import {
	childNode,
	childNodes,
	numberOf,
	textOf,
	type ItemKind,
	type RulesIndex,
	type XmlNodeJson
} from '@chummer/data';
import { createImprovements, type BonusInput } from './bonus.ts';
import type { Character, Cyberware, Gear } from './character.ts';
import { improvement, type Improvement } from './improvement.ts';
import { metatypeNode, metatypeQualities } from './metatype.ts';
import { lifeModuleNode } from './lifemodules.ts';
import { pairBonuses } from './pairs.ts';
import { sustainedImprovements } from './sustained-spells.ts';
import { redliner, type CountedLimb } from './redliner.ts';
import { buildSettings, priorityRow } from './build.ts';
import type { ImprovementSource } from './improvement-types.ts';
import './handlers/index.ts';

export interface CollectResult {
	improvements: Improvement[];
	warnings: string[];
}

interface Item {
	id: string;
	sourceId?: string;
	name: string;
	extra?: string;
	weaponId?: string;
	snapshot?: unknown;
}

/**
 * Every improvement the character's items grant. Items that are not equipped (gear, armor) and
 * powers with no levels grant nothing. Interactive choices are answered by each item's extra.
 */
export function collectImprovements(doc: Character, rules: RulesIndex): CollectResult {
	const improvements: Improvement[] = [];
	const warnings: string[] = [];
	const lookup = (file: string, nameOrId: string) => rules.record(file, nameOrId)?.node;
	const flags: BonusInput['flags'] = {
		adept: doc.adept,
		magician: doc.magician,
		technomancer: doc.technomancer,
		mag: doc.magEnabled,
		res: doc.resEnabled
	};
	const recordOf = (kind: ItemKind, it: Item) =>
		(rules.find(kind, it.sourceId ?? '', it.name)?.node ??
			(it.snapshot as XmlNodeJson | undefined)) as XmlNodeJson | undefined;
	const run = (
		kind: ItemKind,
		source: ImprovementSource,
		it: Item,
		rating = 1,
		wireless = false,
		blocks: string[] = ['bonus'],
		node = recordOf(kind, it)
	) => {
		if (!node) return;
		for (const b of wireless ? [...blocks, 'wirelessbonus'] : blocks) {
			const bonus = childNode(node, b);
			if (!bonus) continue;
			const r = createImprovements(bonus, {
				source,
				// Port of RefreshWirelessBonuses in Gear.cs, Armor.cs and the rest.
				sourceName: b === 'wirelessbonus' ? `${it.id}Wireless` : it.id,
				rating,
				friendlyName: it.name,
				forcedValue: it.weaponId ?? it.extra ?? '',
				lookup,
				flags
			});
			improvements.push(...r.improvements);
			warnings.push(...r.warnings);
		}
	};

	// Port of Character.cs: CreateAsync: the metavariant's bonus, or the metatype's, and the bonuses
	// of the qualities it comes with.
	run(
		'metatype',
		'Metatype',
		{ id: 'metatype', name: doc.metatype.metavariant?.name ?? doc.metatype.name },
		1,
		false,
		['bonus'],
		metatypeNode(doc, rules)
	);
	for (const q of metatypeQualities(doc, rules))
		run(
			'quality',
			'Quality',
			{ id: 'metatype', name: q.name, extra: q.extra },
			1,
			false,
			['firstlevelbonus', 'bonus'],
			q.node
		);

	// Port of Quality.Create: the first instance of a quality also gets its <firstlevelbonus>.
	const seen = new Set<string>();
	for (const q of doc.qualities) {
		if (q.type === 'LifeModule') {
			const node = lifeModuleNode(rules, q.sourceId || q.name);
			run('quality', 'Quality', q, 1, false, ['bonus'], node);
			continue;
		}
		const first = !seen.has(q.name);
		seen.add(q.name);
		run('quality', 'Quality', q, 1, false, first ? ['firstlevelbonus', 'bonus'] : ['bonus']);
	}
	for (const c of doc.critterPowers) run('critterPower', 'CritterPower', c, c.rating || 1);
	for (const m of doc.martialArts) {
		run('martialArt', 'MartialArt', m);
		for (const t of m.techniques) run('technique', 'MartialArtTechnique', t);
	}
	for (const m of doc.metamagics)
		run(m.kind === 'Echo' ? 'echo' : 'metamagic', m.kind === 'Echo' ? 'Echo' : 'Metamagic', m);
	for (const a of doc.arts) run('art', 'Art', a);
	// Port of Uniques/Tradition.cs: Create: the tradition's (or stream's) bonus.
	if (doc.tradition)
		run('tradition', 'Tradition', {
			id: 'tradition',
			name: doc.tradition.name,
			sourceId: doc.tradition.sourceId
		});
	for (const e of doc.enhancements) run('enhancement', 'Enhancement', e);
	// Port of MentorSpirit.Create: the mentor's bonus, then the bonus of each choice taken.
	for (const m of doc.mentorSpirits) {
		run('mentorSpirit', 'MentorSpirit', m);
		const options = childNode(recordOf('mentorSpirit', m), 'choices')?.c ?? [];
		for (const k of ['choice1', 'choice2']) {
			const name = m.choices?.[k];
			const choice = name ? options.find((o) => textOf(o, 'name') === name) : undefined;
			const extra = m.choices?.[k.replace('choice', 'extra')] ?? m.extra;
			if (choice) run('mentorSpirit', 'MentorSpirit', { ...m, extra }, 1, false, ['bonus'], choice);
		}
	}
	for (const s of doc.spells) run('spell', 'Spell', s);
	improvements.push(...sustainedImprovements(doc));
	for (const c of doc.complexForms) run('complexForm', 'ComplexForm', c);
	for (const p of doc.aiPrograms) run('aiProgram', 'AIProgram', p);

	// Port of RefreshWirelessBonuses: a wireless bonus also needs the wireless of what holds it.
	const gear = (g: Gear, parentWireless = true) => {
		if (!g.equipped) return;
		// Port of Gear.cs: Create, Copy and ChangeEquippedStatus: a focus does nothing until bonded.
		const category = g.category ?? textOf(recordOf('gear', g), 'category');
		if (!category?.endsWith('Foci') || g.bonded)
			run('gear', 'Gear', g, g.rating || 1, g.wirelessOn && parentWireless);
		for (const c of g.children) gear(c, g.wirelessOn);
	};
	const ware = (w: Cyberware, parentWireless = true) => {
		const kind = w.kind === 'Bioware' ? 'bioware' : 'cyberware';
		run(kind, w.kind, w, w.rating || 1, w.wirelessOn && parentWireless);
		for (const c of w.children) ware(c, w.wirelessOn);
		for (const g of w.gear) gear(g, w.wirelessOn);
	};
	for (const w of doc.cyberware) ware(w);
	const wareNode = (w: Cyberware) => recordOf(w.kind === 'Bioware' ? 'bioware' : 'cyberware', w);
	for (const p of pairBonuses(doc.cyberware, wareNode)) {
		const w = p.ware;
		// Port of RefreshWirelessBonuses: mode="replace" turns the ware's own bonus off.
		if (p.replaces)
			for (const i of improvements)
				if (i.source === w.kind && i.sourceName === w.id) i.enabled = false;
		run(
			w.kind === 'Bioware' ? 'bioware' : 'cyberware',
			w.kind,
			{ ...w, id: w.id + p.suffix },
			w.rating || 1,
			false,
			[p.bonus.n],
			wareNode(w)
		);
	}
	for (const a of doc.armor) {
		if (!a.equipped) continue;
		run('armor', 'Armor', a, a.rating || 1, a.wirelessOn);
		for (const m of a.mods)
			if (m.equipped) run('armorMod', 'ArmorMod', m, m.rating || 1, m.wirelessOn && a.wirelessOn);
		for (const g of a.gear) gear(g, a.wirelessOn);
	}
	for (const w of doc.weapons)
		for (const a of w.accessories)
			if (a.equipped)
				run('accessory', 'WeaponAccessory', a, a.rating || 1, a.wirelessOn && w.wirelessOn);
	for (const g of doc.gear) gear(g);
	// Port of Gear.ReaddImprovements: a bonded stacked focus applies its foci while its item is
	// equipped.
	for (const s of doc.stackedFoci) {
		if (!s.bonded || !doc.gear.find((g) => g.id === s.gearId)?.equipped) continue;
		for (const g of s.gear) run('gear', 'StackedFocus', { ...g, id: s.id }, g.rating || 1);
	}
	// Adept powers come last, because the rest can give them free levels. Magic is not known here, so
	// the sheet takes off the levels it does not allow.
	for (const p of adeptPowers(doc, improvements, rules))
		if (p.total > 0) run('power', 'Power', p.power, p.total);
	// Port of Character.InitiateGrade and SubmersionGrade setters: each grade raises the MAG (and
	// MAGAdept) or RES maximum by one.
	const grade = (techno: boolean) =>
		Math.max(
			0,
			...doc.initiationGrades.filter((g) => g.technomancer === techno).map((g) => g.grade)
		);
	const initiate = grade(false);
	for (const name of initiate ? ['MAG', 'MAGAdept'] : [])
		improvements.push(
			improvement({
				type: 'Attribute',
				source: 'Initiation',
				sourceName: '',
				improvedName: name,
				max: 1,
				rating: initiate
			})
		);
	const submersion = grade(true);
	if (submersion)
		improvements.push(
			improvement({
				type: 'Attribute',
				source: 'Submersion',
				sourceName: '',
				improvedName: 'RES',
				max: 1,
				rating: submersion
			})
		);
	// Port of Attribute.Core.cs: Degrade: burned Edge lowers the minimum.
	if (doc.burnedEdge)
		improvements.push(
			improvement({
				type: 'Attribute',
				source: 'BurnedEdge',
				sourceName: '',
				improvedName: 'EDG',
				min: -doc.burnedEdge,
				rating: 1
			})
		);
	improvements.push(...talentSkillImprovements(doc, rules));
	// Redliner and Cyber-Singularity Seeker bonuses from the cyberlimbs.
	const limb = (w: Cyberware): CountedLimb => {
		const node = recordOf(w.kind === 'Bioware' ? 'bioware' : 'cyberware', w);
		return {
			limbSlot: textOf(node, 'limbslot') ?? '',
			limbSlotCount: Number(textOf(node, 'limbslotcount') ?? 1) || 1,
			children: w.children.map(limb)
		};
	};
	improvements.push(
		...redliner(improvements, doc.cyberware.map(limb), {
			created: doc.created,
			exclude: buildSettings(doc, rules).sheet.redlinerExcludes
		}).improvements
	);
	// Port of ImprovementManager: custom improvements the user added count like any other.
	const drugs = drugImprovements(doc, rules, { lookup, flags, improvements });
	improvements.push(...drugs.improvements);
	warnings.push(...drugs.warnings);
	improvements.push(...customImprovements(doc));
	return { improvements, warnings };
}

/**
 * The free skill levels of a priority talent: a SkillBase improvement of the talent's skillval on
 * each chosen skill (up to skillqty), or else a SkillGroupBase improvement of its skillgroupval on
 * the chosen group. Port of Chummer/Forms/Character Creation Forms/SelectMetatypePriority.cs:
 * the talent skill handling with AddFreeSkills (improvement source Heritage).
 */
function talentSkillImprovements(doc: Character, rules: RulesIndex): Improvement[] {
	const p = doc.priorities;
	if ((doc.buildMethod !== 'Priority' && doc.buildMethod !== 'SumtoTen') || !p?.talent) return [];
	const row = priorityRow(rules, 'Talent', p.special, buildSettings(doc, rules).priorityTable);
	const talent = childNodes(childNode(row, 'talents'), 'talent').find(
		(t) => textOf(t, 'value') === p.talent
	);
	if (!talent) return [];
	const skillVal = numberOf(talent, 'skillval');
	const groupVal = numberOf(talent, 'skillgroupval');
	const type = skillVal > 0 ? 'SkillBase' : 'SkillGroupBase';
	const value = skillVal > 0 ? skillVal : groupVal;
	const qty = skillVal > 0 ? numberOf(talent, 'skillqty') : numberOf(talent, 'skillgroupqty', 1);
	if (value <= 0) return [];
	return p.talentSkills
		.filter(Boolean)
		.slice(0, qty)
		.map((name) =>
			improvement({ type, source: 'Heritage', sourceName: '', improvedName: name, value })
		);
}
