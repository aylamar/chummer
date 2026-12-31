// SPDX-License-Identifier: GPL-3.0-or-later
// Export a character document as a .chum5 file Chummer5a can open.
// Field names follow Chummer/Backend/Characters/Character.cs: Save and each item's Save method, the
// same names map.ts reads, so an export imports back to the same document.
import {
	childNode,
	numberOf,
	textOf,
	type ItemKind,
	type RulesIndex,
	type XmlNodeJson
} from '@chummer/data';
import {
	adeptPowers,
	ATTRIBUTE_NAMES,
	buildSettings,
	buildSheet,
	checkBuild,
	priorityRow,
	prototypeTranshumanAllowance,
	talentMinimum,
	type Character,
	type Cyberware,
	type Gear,
	type Improvement,
	type Weapon
} from '@chummer/engine';
import { GRANTS, isGrant } from './improvements.ts';
import { markdownToRtf } from './rich-text.ts';

/**
 * The version written to <appversion>: the newest file format the importer knows, so Chummer
 * runs none of its upgrades for older files on the export.
 */
export const EXPORT_APP_VERSION = '5.255.949';

export interface ExportOptions {
	rules: RulesIndex;
	/** The character's improvements, as the sheet uses them; Chummer loads them as saved. */
	improvements: readonly Improvement[];
	/** Current karma and nuyen, as the sheet works them out. */
	karma: number;
	nuyen: number;
	/** Ids for locations and other things the document keeps by name. */
	newId?: () => string;
	/** Portraits as base64 images, and the main one's index or -1 (Character.SaveMugshots). */
	mugshots?: { images: readonly string[]; main: number };
}

interface El {
	n: string;
	t?: string;
	a?: Record<string, string>;
	c?: El[];
}

type Value = string | number | boolean | undefined | null;
const str = (v: Value): string | undefined =>
	v === undefined || v === null
		? undefined
		: typeof v === 'boolean'
			? v
				? 'True'
				: 'False'
			: String(v);
/** A leaf element; undefined values become empty elements, as Chummer writes them. */
const el = (n: string, v?: Value): El => ({ n, t: str(v) ?? '' });
const box = (n: string, c: (El | undefined | false)[]): El => ({
	n,
	c: c.filter((x): x is El => !!x)
});

const esc = (s: string) =>
	s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Characters XML 1.0 can't hold; Chummer cleans them out the same way.
// eslint-disable-next-line no-control-regex
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

function write(e: El, depth: number, out: string[]) {
	const pad = '  '.repeat(depth);
	const attrs = Object.entries(e.a ?? {})
		.map(([k, v]) => ` ${k}="${esc(clean(v))}"`)
		.join('');
	if (e.c?.length) {
		out.push(`${pad}<${e.n}${attrs}>${e.t ? esc(clean(e.t)) : ''}`);
		for (const c of e.c) write(c, depth + 1, out);
		out.push(`${pad}</${e.n}>`);
	} else if (e.t) out.push(`${pad}<${e.n}${attrs}>${esc(clean(e.t))}</${e.n}>`);
	else out.push(`${pad}<${e.n}${attrs} />`);
}

export function serializeXml(root: El): string {
	const out = ['<?xml version="1.0" encoding="utf-8"?>'];
	write(root, 0, out);
	return out.join('\n') + '\n';
}

/** Record fields that are about choosing the item, or that the export writes from the document. */
const OMIT = new Set([
	'id',
	'name',
	'category',
	'source',
	'page',
	'required',
	'forbidden',
	'hide',
	'gears',
	'mods',
	'weapons',
	'accessories',
	'underbarrels',
	'weaponmounts',
	'cyberwares',
	'biowares',
	'subsystems',
	'children',
	'clips'
]);

const fromJson = (n: XmlNodeJson): El => ({
	n: n.n,
	...(n.t ? { t: n.t } : {}),
	...(n.a ? { a: { ...n.a } } : {}),
	...(n.c?.length ? { c: n.c.map(fromJson) } : {})
});

interface ItemLike {
	id: string;
	sourceId: string;
	name: string;
	category?: string;
	extra?: string;
	source?: string;
	page?: string;
	notes?: string;
	snapshot?: unknown;
	cost?: string;
	discounted?: boolean;
	stolen?: boolean;
}

/** Cyberware record fields that Cyberware.Create reads into fields Save writes under another name. */
const WARE_SAVE_NAMES: Record<string, string> = {
	modularmount: 'hasmodularmount',
	mountsto: 'plugsintomodularmount'
};
/** Cyberware record flags that are on when present (Cyberware.Create); Load reads True or False. */
const WARE_PRESENCE_FLAGS = new Set([
	'inheritattributes',
	'addtoparentess',
	'addtoparentcapacity',
	'isgeneware'
]);

const MAX_RATING_KINDS = new Set<ItemKind>([
	'armor',
	'cyberware',
	'bioware',
	'gear',
	'vehicleMod',
	'weapon',
	'accessory'
]);

/** The karma the build check spends on the metatype. */
function metatypeKarma(doc: Character, opts: ExportOptions): number {
	const ctx = { rules: opts.rules, improvements: opts.improvements };
	const check = checkBuild(doc, { ...ctx, sheet: buildSheet(doc, ctx) });
	return check.karmaSpent.find((s) => s.label === 'Metatype')?.karma ?? 0;
}

/** The nuyen a character in creation has left. */
function leftInCreation(doc: Character, opts: ExportOptions): number {
	const { rules, improvements } = opts;
	const { pools } = checkBuild(doc, {
		rules,
		improvements,
		sheet: buildSheet(doc, { rules, improvements })
	});
	return +(pools.nuyen.available - pools.nuyen.used).toFixed(2);
}

/** Port of LifestyleQuality.cs: ConvertToLifestyleQualityType. */
function lifestyleQualityType(category: string): string {
	const c = category.toUpperCase();
	return c === 'NEGATIVE'
		? 'Negative'
		: c === 'POSITIVE'
			? 'Positive'
			: c === 'CONTRACTS'
				? 'Contracts'
				: 'Entertainment';
}

export function exportChum5(doc: Character, opts: ExportOptions): string {
	const { rules } = opts;
	const left = doc.created ? undefined : leftInCreation(doc, opts);
	const newId = opts.newId ?? (() => crypto.randomUUID());

	const recordOf = (kind: ItemKind, it: ItemLike): XmlNodeJson | undefined =>
		(rules.find(kind, it.sourceId, it.name)?.node ?? it.snapshot) as XmlNodeJson | undefined;

	/**
	 * An item: its guid and source id, the record's own fields (cost, avail, bonus and so on, as
	 * Chummer copies them into a save), then the document's values over them.
	 */
	const item = (tag: string, kind: ItemKind | undefined, it: ItemLike, extras: El[]): El => {
		const rec = kind ? recordOf(kind, it) : (it.snapshot as XmlNodeJson | undefined);
		// A Variable(min-max) cost is saved as the price picked (Gear.Create and the like write it
		// over the record's); the engine prices an item with none picked at the minimum. Gear that
		// came with its vehicle is created with a cost of 0 (Vehicle.Create), and so is an armor's
		// own mod (Armor.Create sets its Cost to "0"; ArmorMod.OwnCost never looks at
		// IncludedInArmor, so a mod saved at the record's price is charged again: SCSi's Sleeping
		// Tiger cost 15,000 more with its Ruthenium Polymer Coating).
		const variable = /^Variable\((\d+(?:\.\d+)?)-/.exec(textOf(rec, 'cost') ?? '');
		const included = (it as { includedInParent?: boolean }).includedInParent;
		const cost =
			it.cost ?? ((tag === 'gear' || tag === 'armormod') && included ? '0' : variable?.[1]);
		const own = [
			el('guid', it.id),
			el('sourceid', it.sourceId || rec?.c?.find((c) => c.n === 'id')?.t || ''),
			el('name', it.name),
			el('category', it.category ?? textOf(rec, 'category')),
			el('extra', it.extra),
			el('source', it.source ?? textOf(rec, 'source')),
			el('page', it.page ?? textOf(rec, 'page')),
			el('notes', it.notes),
			...(it.discounted ? [el('discountedcost', true)] : []),
			...(it.stolen ? [el('stolen', true)] : []),
			...(cost ? [el('cost', cost)] : []),
			...extras
		];
		const taken = new Set(own.map((e) => e.n));
		// Create reads the record's <rating> as the maximum rating and Save writes it as
		// <maxrating> (Armor, Cyberware, Gear, VehicleMod, Weapon, WeaponAccessory); Load reads
		// only <maxrating>, so customized cyberlimb attributes lost their {STRMaximum} cap.
		const renamed = (c: XmlNodeJson): XmlNodeJson => {
			if (c.n === 'rating' && kind && MAX_RATING_KINDS.has(kind)) return { ...c, n: 'maxrating' };
			// LifestyleQuality.Create reads <multiplierbaseonly> into BaseMultiplier, which Save
			// writes and Load reads as <basemultiplier>: Extra Secure's +20% of the base cost was
			// lost (BLUE's Redmond cost 1,100¥ less).
			if (c.n === 'multiplierbaseonly' && kind === 'lifestyleQuality')
				return { ...c, n: 'basemultiplier' };
			if (kind !== 'cyberware' && kind !== 'bioware') return c;
			// Cyberware.Create reads these under other names, or by their presence alone, and Save
			// writes what Load reads back: SCSi's Modular Connector lost its arm's attributes and
			// mount when an empty <inheritattributes /> loaded as False.
			const saveName = WARE_SAVE_NAMES[c.n];
			if (saveName) return { ...c, n: saveName };
			if (WARE_PRESENCE_FLAGS.has(c.n)) return { n: c.n, t: c.t === 'False' ? 'False' : 'True' };
			return c;
		};
		const copied = (rec?.c ?? [])
			.map(renamed)
			.filter((c) => !OMIT.has(c.n) && !taken.has(c.n))
			.map(fromJson);
		return box(tag, [...own, ...copied]);
	};

	// Locations are saved with ids, and items point at them by id.
	const locationIds: Record<string, Map<string, string>> = {};
	const locationSection = (list: keyof Character['locations'], tag: string): El => {
		const map = (locationIds[list] = new Map());
		return box(
			tag,
			doc.locations[list].map((name) => {
				const id = newId();
				map.set(name, id);
				return box('location', [el('guid', id), el('name', name), el('notes', '')]);
			})
		);
	};
	const sections = {
		gear: locationSection('gear', 'gearlocations'),
		armor: locationSection('armor', 'armorlocations'),
		weapons: locationSection('weapons', 'weaponlocations'),
		vehicles: locationSection('vehicles', 'vehiclelocations')
	};
	const loc = (list: keyof Character['locations'], name: string | undefined) =>
		el('location', name ? (locationIds[list]?.get(name) ?? name) : '');

	// --- Equipment -----------------------------------------------------------------------------
	/**
	 * A device's matrix attributes. One with an attribute array that was never swapped has none in
	 * the document; Gear.Create splits the array into them and Save writes them, and Load reads
	 * them back (an empty one stays empty), so the export writes the array's values.
	 */
	const matrixEls = (g: Gear): El[] => {
		const array = g.matrixAttributes
			? undefined
			: textOf(recordOf('gear', g), 'attributearray')?.split(',');
		const m =
			g.matrixAttributes ??
			(array && {
				attack: array[0] ?? '',
				sleaze: array[1] ?? '',
				dataProcessing: array[2] ?? '',
				firewall: array[3] ?? ''
			});
		return m
			? [
					el('attack', m.attack),
					el('sleaze', m.sleaze),
					el('dataprocessing', m.dataProcessing),
					el('firewall', m.firewall)
				]
			: [];
	};
	const gear = (g: Gear, list: keyof Character['locations'] = 'gear'): El =>
		item('gear', 'gear', g, [
			el('rating', g.rating),
			el('qty', g.qty),
			el('equipped', g.equipped),
			el('wirelesson', g.wirelessOn),
			loc(list, g.location),
			el('includedinparent', g.includedInParent),
			el('bonded', g.bonded),
			...matrixEls(g),
			el('overclocked', overclocked(g.overclocked)),
			el('matrixcmfilled', g.matrixCMFilled ?? 0),
			el('active', !!g.activeCommlink),
			el('homenode', !!g.homeNode),
			box(
				'children',
				g.children.map((c) => gear(c, list))
			)
		]);
	const gears = (list: readonly Gear[], where: keyof Character['locations'] = 'gear') =>
		box(
			'gears',
			list.map((g) => gear(g, where))
		);

	const cyberware = (w: Cyberware): El =>
		item('cyberware', w.kind === 'Bioware' ? 'bioware' : 'cyberware', w, [
			el('improvementsource', w.kind),
			el('grade', w.grade),
			el('rating', w.rating),
			el('location', w.location),
			el('includedinparent', w.includedInParent),
			el('essdiscount', w.essenceDiscount),
			el('prototypetranshuman', w.prototypeTranshuman),
			...(w.limbStrength !== undefined ? [el('str', w.limbStrength)] : []),
			...(w.limbAgility !== undefined ? [el('agi', w.limbAgility)] : []),
			el('wirelesson', w.wirelessOn),
			box('children', w.children.map(cyberware)),
			gears(w.gear)
		]);

	// Loaded rounds are saved as gear in the clip, pointed at by id (Weapon.cs: Save, Clip.Save).
	const clipGear: Gear[] = [];
	const weapon = (
		w: Weapon,
		list: keyof Character['locations'] = 'weapons',
		underbarrel = false
	): El => {
		const clips = w.clips.map((c) => {
			let id = '00000000-0000-0000-0000-000000000000';
			if (c.ammo) {
				const g = { ...structuredClone(c.ammo), id: newId(), qty: c.rounds };
				clipGear.push(g);
				id = g.id;
			}
			return box('clip', [el('count', c.rounds), el('id', id)]);
		});
		// Port of Weapon.cs: Save: an underbarrel weapon that came with its weapon is saved as
		// <included> (IncludedInWeapon); a weapon an item added (cyberware, gear) has its cost set
		// to 0 when it is created.
		const saved = w.includedInParent && !underbarrel && !w.cost ? { ...w, cost: '0' } : w;
		return item('weapon', 'weapon', saved, [
			...(underbarrel ? [el('included', w.includedInParent)] : []),
			el('equipped', w.equipped),
			loc(list, w.location),
			el('activeammo', w.activeAmmo),
			el('includedinparent', w.includedInParent),
			...(w.cyberwareId ? [el('cyberware', true), el('parentid', w.cyberwareId)] : []),
			...Object.entries(w.saved ?? {}).map(([k, v]) => el(k, v)),
			el('wirelesson', w.wirelessOn),
			box(
				'accessories',
				w.accessories.map((a) =>
					item('accessory', 'accessory', a, [
						el('mount', a.mount),
						el('extramount', a.extraMount),
						el('rating', a.rating),
						el('equipped', a.equipped),
						el('included', a.includedInParent),
						el('wirelesson', a.wirelessOn),
						gears(a.gear)
					])
				)
			),
			box(
				'underbarrel',
				w.underbarrel.map((u) => weapon(u, list, true))
			),
			el('activeammoslot', w.activeClip + 1),
			box('clips', clips)
		]);
	};

	const vehicleMod = (m: Character['vehicles'][number]['mods'][number]): El =>
		item('mod', 'vehicleMod', m, [
			el('rating', m.rating),
			el('included', m.includedInParent),
			el('equipped', m.equipped),
			box(
				'weapons',
				m.weapons.map((w) => weapon(w, 'vehicles'))
			),
			box('cyberwares', m.cyberware.map(cyberware))
		]);

	// Weapons are written first so their clip gear can join the gear list.
	const weaponEls = doc.weapons.map((w) => weapon(w));
	const vehicleEls = doc.vehicles.map((v) => {
		const before = clipGear.length;
		const vw = v.weapons.map((w) => weapon(w, 'vehicles'));
		const mounts = v.weaponMounts.map((m) =>
			item('weaponmount', 'weaponMount', m, [
				el('included', m.includedInParent),
				box(
					'weaponmountoptions',
					m.options.map((o) =>
						box('weaponmountoption', [el('sourceid', o.sourceId), el('name', o.name)])
					)
				),
				box(
					'weapons',
					m.weapons.map((w) => weapon(w, 'vehicles'))
				),
				box('mods', m.mods.map(vehicleMod))
			])
		);
		const mods = v.mods.map(vehicleMod);
		const ammo = clipGear.splice(before);
		return item('vehicle', 'vehicle', v, [
			loc('vehicles', v.location),
			box('mods', mods),
			box('weaponmounts', mounts),
			box('weapons', vw),
			gears([...v.gear, ...ammo], 'vehicles'),
			el('physicalcmfilled', v.physicalCMFilled),
			el('matrixcmfilled', v.matrixCMFilled)
		]);
	});

	const armorEls = doc.armor.map((a) =>
		item('armor', 'armor', a, [
			el('rating', a.rating),
			el('equipped', a.equipped),
			loc('armor', a.location),
			el('wirelesson', a.wirelessOn),
			box(
				'armormods',
				a.mods.map((m) =>
					item('armormod', 'armorMod', m, [
						el('rating', m.rating),
						el('equipped', m.equipped),
						el('included', m.includedInParent),
						// Armor.Create: an included mod takes no capacity and its rating is its maximum.
						...(m.includedInParent ? [el('armorcapacity', '[0]'), el('maxrating', m.rating)] : []),
						el('wirelesson', m.wirelessOn),
						gears(m.gear)
					])
				)
			),
			gears(a.gear)
		])
	);

	// --- Attributes ------------------------------------------------------------------------------
	const metaNode = recordOf('metatype', {
		id: '',
		sourceId: doc.metatype.sourceId,
		name: doc.metatype.name
	});
	const variantNode = doc.metatype.metavariant
		? childNodes(childNode(metaNode, 'metavariants'), 'metavariant').find(
				(v) =>
					textOf(v, 'name') === doc.metatype.metavariant!.name ||
					(textOf(v, 'id') ?? '').toLowerCase() === doc.metatype.metavariant!.sourceId
			)
		: undefined;
	const metaValue = (abbrev: string, part: 'min' | 'max' | 'aug') => {
		const key = abbrev.toLowerCase() + part;
		return textOf(variantNode, key) ?? textOf(metaNode, key) ?? (part === 'min' ? '1' : '6');
	};
	const special = ['MAG', 'MAGAdept', 'RES', 'DEP', 'EDG', 'ESS'];
	const attributeEls = ATTRIBUTE_NAMES.map((a) => {
		const choice = doc.attributes[a] ?? { base: 0, karma: 0 };
		return box('attribute', [
			el('name', a),
			el(
				'metatypemin',
				choice.metatypeMin ??
					talentMinimum(doc, rules, a) ??
					metaValue(a === 'MAGAdept' ? 'MAG' : a, 'min')
			),
			el('metatypemax', metaValue(a === 'MAGAdept' ? 'MAG' : a, 'max')),
			el('metatypeaugmax', metaValue(a === 'MAGAdept' ? 'MAG' : a, 'aug')),
			el('base', choice.base),
			el('karma', choice.karma),
			el('metatypecategory', special.includes(a) ? 'Special' : 'Standard')
		]);
	});

	// --- Skills ----------------------------------------------------------------------------------
	const owned = new Map(doc.skills.map((s) => [s.sourceId.toLowerCase() || s.name, s]));
	const skillRecords = rules.bundle.files['skills.xml']?.skills ?? [];
	const specs = (list: { name: string; free: boolean; expertise: boolean }[]) =>
		box(
			'specs',
			list.map((s) =>
				box('spec', [
					el('guid', newId()),
					el('name', s.name),
					el('free', s.free),
					el('expertise', s.expertise)
				])
			)
		);
	const activeSkill = (
		s: Pick<
			Character['skills'][number],
			'sourceId' | 'name' | 'base' | 'karma' | 'specializations' | 'buyWithKarma'
		>,
		recName: string | undefined
	) => {
		const specific =
			recName && s.name !== recName && s.name.startsWith(recName + ' (')
				? s.name.slice(recName.length + 2, -1)
				: undefined;
		return box('skill', [
			el('guid', newId()),
			el('suid', s.sourceId),
			el('isknowledge', false),
			el('karma', s.karma),
			el('base', s.base),
			el('notes', ''),
			el('buywithkarma', !!s.buyWithKarma),
			specific ? el('specific', specific) : undefined,
			s.specializations.length ? specs(s.specializations) : undefined
		]);
	};
	const skillEls: El[] = [];
	const written = new Set<Character['skills'][number]>();
	for (const r of skillRecords) {
		if (textOf(r.node, 'exotic') === 'True') continue;
		const s = owned.get(r.id.toLowerCase());
		if (s) written.add(s);
		skillEls.push(
			activeSkill(
				s ?? { sourceId: r.id.toLowerCase(), name: r.name, base: 0, karma: 0, specializations: [] },
				r.name
			)
		);
	}
	for (const s of doc.skills)
		if (!written.has(s))
			skillEls.push(
				activeSkill(
					s,
					rules.find('skill', s.sourceId, s.name)?.name ?? s.name.replace(/ \(.*\)$/, '')
				)
			);
	// Port of SkillsSection.cs: Save: knowledge skills go in <knoskills>; Load reads only that
	// list for them, so knowledge skills under <skills> were dropped.
	const knowledgeEls: El[] = [];
	for (const k of doc.knowledgeSkills)
		knowledgeEls.push(
			box('skill', [
				el('guid', GUID.test(k.id) ? k.id : newId()),
				el('suid', k.sourceId || '00000000-0000-0000-0000-000000000000'),
				el('isknowledge', true),
				el('karma', k.karma),
				el('base', k.base),
				el('notes', ''),
				el('name', k.name),
				el('type', k.type),
				el('isnativelanguage', k.native),
				el('buywithkarma', !!k.buyWithKarma),
				k.specializations.length ? specs(k.specializations) : undefined
			])
		);

	// --- Improvements ----------------------------------------------------------------------------
	const improvementEl = (i: {
		uniqueName?: string;
		target?: string;
		improvedName: string;
		sourceName: string;
		min: number;
		max: number;
		augmented: number;
		augmentedMax: number;
		value: number;
		rating: number;
		exclude?: string;
		condition?: string;
		type: string;
		source: string;
		custom: boolean;
		customName?: string;
		customGroup?: string;
		enabled: boolean;
		notes?: string;
	}) =>
		box('improvement', [
			i.uniqueName ? el('unique', i.uniqueName) : undefined,
			el('target', i.target),
			el('improvedname', i.improvedName),
			el('sourcename', i.sourceName),
			el('min', i.min),
			el('max', i.max),
			el('aug', i.augmented),
			el('augmax', i.augmentedMax),
			el('val', i.value),
			el('rating', i.rating),
			el('exclude', i.exclude),
			el('condition', i.condition),
			el('improvementttype', i.type),
			el('improvementsource', i.source),
			el('custom', i.custom),
			el('customname', i.customName),
			el('customid', ''),
			el('customgroup', i.customGroup),
			el('addtorating', 0),
			el('enabled', i.enabled ? 1 : 0),
			el('order', 0),
			el('notes', i.notes)
		]);
	// The improvement of an item that added another, such as a quality or a spell, names that by its
	// id (see GRANTS), which is how Chummer (and the import) know whose it is.
	const granted = new Map<string, string[]>();
	for (const [type, key] of GRANTS)
		for (const x of doc[key])
			if (x.addedBy) {
				const by = `${type}|${x.addedBy}`;
				granted.set(by, [...(granted.get(by) ?? []), x.id]);
			}
	// The adept powers that only free levels bring, which Chummer keeps among the powers.
	const grantedPowers = adeptPowers(doc, opts.improvements, opts.rules)
		.filter((x) => x.granted)
		.map(({ power }) => ({ was: power.id, power: { ...power, id: newId(), addedBy: undefined } }));
	const powerIds = new Map(grantedPowers.map((x) => [x.was, x.power.id]));
	const grantFor = (i: Improvement) =>
		isGrant(i.type) && !i.improvedName
			? (granted.get(`${i.type}|${i.sourceName}`)?.shift() ?? '')
			: i.improvedName;
	const improvementEls = [
		...opts.improvements
			.filter((i) => !i.custom)
			.map((i) =>
				improvementEl({
					...i,
					improvedName: grantFor(i),
					sourceName: powerIds.get(i.sourceName) ?? i.sourceName,
					custom: false,
					enabled: i.enabled !== false
				})
			),
		...doc.customImprovements.map((c) =>
			improvementEl({
				...c,
				sourceName: c.id,
				source: 'Custom',
				custom: true,
				customName: c.name,
				customGroup: c.group
			})
		)
	];

	// --- Magic and resonance ---------------------------------------------------------------------
	const t = doc.tradition;
	const tradition = t
		? box('tradition', [
				el('guid', newId()),
				el('sourceid', t.sourceId),
				el('name', t.name),
				el('drain', t.drain ?? textOf(rules.find('tradition', t.sourceId, t.name)?.node, 'drain')),
				el('spiritcombat', t.spirits.combat),
				el('spiritdetection', t.spirits.detection),
				el('spirithealth', t.spirits.health),
				el('spiritillusion', t.spirits.illusion),
				el('spiritmanipulation', t.spirits.manipulation),
				el('traditiontype', t.stream ? 'RES' : 'MAG')
			])
		: box('tradition', []);

	const p = doc.priorities;
	const id = doc.identity;
	const character = box('character', [
		el('appversion', EXPORT_APP_VERSION),
		el('gameedition', 'SR5'),
		// The setting the engine built with, by id, as Chummer keys its built-in settings: Chummer
		// would swap an unknown key such as "default.xml" for its closest match.
		el('settings', buildSettings(doc, rules).id || doc.settings),
		el('buildmethod', doc.buildMethod),
		el('created', doc.created),
		// Chummer sets this when MAG, RES or DEP is switched on before the character is created (the
		// MAGEnabled setter and the like); with none saved it skips Essence loss altogether
		// (Character.RefreshEssenceLossImprovements). The engine starts from the metatype's ESS
		// maximum then, so write that.
		el(
			'essenceatspecialstart',
			doc.essenceAtSpecialStart ??
				(!doc.created && (doc.magEnabled || doc.resEnabled || doc.depEnabled)
					? metaValue('ESS', 'max')
					: undefined)
		),
		el('metatype', doc.metatype.name),
		el('metatypeid', doc.metatype.sourceId),
		el('metatypecategory', doc.metatype.category),
		el('metavariant', doc.metatype.metavariant?.name),
		el('metavariantid', doc.metatype.metavariant?.sourceId),
		el('name', id.name),
		el('alias', id.alias),
		el('playername', id.playerName),
		el('sex', id.sex),
		el('age', id.age),
		el('eyes', id.eyes),
		el('hair', id.hair),
		el('skin', id.skin),
		el('height', id.height),
		el('weight', id.weight),
		el('description', id.description),
		el('background', id.background),
		el('concept', id.concept),
		el('notes', markdownToRtf(id.notes)),
		el('gamenotes', markdownToRtf(id.gameNotes)),
		el('mainmugshotindex', opts.mugshots?.images.length ? opts.mugshots.main : -1),
		box(
			'mugshots',
			(opts.mugshots?.images ?? []).map((m) => el('mugshot', m))
		),
		el('primaryarm', id.primaryArm),
		...(p
			? [
					el('prioritymetatype', p.metatype),
					el('priorityattributes', p.attributes),
					el('priorityspecial', p.special),
					el('priorityskills', p.skills),
					el('priorityresources', p.resources),
					el('prioritytalent', p.talent),
					box(
						'priorityskills',
						p.talentSkills.map((s) => el('priorityskill', s))
					)
				]
			: []),
		// Port of SelectMetatypePriority: the resources priority's nuyen is saved as StartingNuyen
		// (TotalStartingNuyen adds the karma turned into nuyen to it).
		el(
			'startingnuyen',
			p
				? numberOf(
						priorityRow(rules, 'Resources', p.resources, buildSettings(doc, rules).priorityTable),
						'resources'
					)
				: 0
		),
		el('sumtoten', doc.sumToTen),
		el('buildkarma', doc.buildKarma),
		el('nuyenbp', doc.nuyenBP),
		// Character.Load reads the karma the metatype cost from <metatypebp> (set when the
		// metatype is picked) and never works it out again, so a character in creation needs it.
		el('metatypebp', doc.created ? 0 : metatypeKarma(doc, opts)),
		el('magsplitadept', doc.magSplitAdept),
		// CHUMMER: in creation, Character.Nuyen holds what the build has left (the creation totals
		// refresh it) and Load keeps the saved value, so a file needs it; this is Chummer's own
		// <nuyenleft> for every sample. The karma left is not written: Chummer's saved
		// values disagreed with the build check's (Fuzzy-chargen 0, the check 4), so it stays the
		// career total until traced.
		el('karma', Math.trunc(opts.karma)),
		el('nuyen', left ?? opts.nuyen),
		el('magenabled', doc.magEnabled),
		el('resenabled', doc.resEnabled),
		el('depenabled', doc.depEnabled),
		el('adept', doc.adept),
		el('magician', doc.magician),
		el('technomancer', doc.technomancer),
		el('ai', doc.ai),
		el('critter', doc.critter),
		// Character.Load reads the Prototype Transhuman allowance from here, not from the
		// quality's improvement; without it every prototype bioware costs Essence again.
		el('prototypetranshuman', prototypeTranshumanAllowance(opts.improvements)),
		el('physicalcmfilled', doc.condition.physical),
		el('stuncmfilled', doc.condition.stun),
		el('streetcred', doc.streetCred),
		el('notoriety', doc.notoriety),
		el('publicawareness', doc.publicAwareness),
		el('burntstreetcred', doc.burntStreetCred),
		box('attributes', attributeEls),
		box('newskills', [
			box('skills', skillEls),
			box('knoskills', knowledgeEls),
			box(
				'groups',
				doc.skillGroups.map((g) =>
					box('group', [
						el('guid', newId()),
						el('name', g.name),
						el('base', g.base),
						el('karma', g.karma)
					])
				)
			)
		]),
		box(
			'qualities',
			doc.qualities.map((q) =>
				item('quality', 'quality', q, [
					// Quality.Create reads the record's <karma> as BP and Save writes it as <bp>, which
					// Load reads (a free quality an item added is saved with 0).
					el(
						'bp',
						q.free ? 0 : Math.trunc(Number(textOf(recordOf('quality', q), 'karma') ?? 0) || 0)
					),
					el('qualitytype', q.type),
					el('qualitysource', q.origin),
					el('contributetolimit', q.contributesToLimit),
					el('contributetobp', q.contributesToBP),
					el('free', q.free)
				])
			)
		),
		box(
			'spells',
			doc.spells.map((s) =>
				item('spell', 'spell', s, [
					el('limited', s.limited),
					el('extended', s.extended),
					el('alchemical', s.alchemical),
					el('freebonus', s.freeBonus),
					el('grade', s.grade)
				])
			)
		),
		box(
			'powers',
			[...doc.powers, ...grantedPowers.map((x) => x.power)].map((pw) =>
				item('power', 'power', pw, [
					el('rating', pw.rating),
					el('discounted', pw.discountedAdeptWay),
					el('discountedgeas', pw.discountedGeas)
				])
			)
		),
		box(
			'complexforms',
			doc.complexForms.map((c) => item('complexform', 'complexForm', c, [el('grade', c.grade)]))
		),
		box(
			'aiprograms',
			doc.aiPrograms.map((a) =>
				item('aiprogram', 'aiProgram', a, [
					el('candelete', !a.free),
					el('isadvancedprogram', a.category === 'Advanced Programs')
				])
			)
		),
		box(
			'critterpowers',
			doc.critterPowers.map((c) =>
				item('critterpower', 'critterPower', c, [
					el('rating', c.rating),
					el('counttowardslimit', !c.free),
					el('grade', c.grade)
				])
			)
		),
		box(
			'martialarts',
			doc.martialArts.map((m) =>
				item('martialart', 'martialArt', m, [
					el('isquality', m.free),
					box(
						'martialarttechniques',
						m.techniques.map((tq) => item('martialarttechnique', 'technique', tq, []))
					)
				])
			)
		),
		box(
			'metamagics',
			doc.metamagics.map((m) =>
				item('metamagic', m.kind === 'Echo' ? 'echo' : 'metamagic', m, [
					el('improvementsource', m.kind),
					el('grade', m.grade),
					el('paidwithkarma', m.paidWithKarma)
				])
			)
		),
		box(
			'arts',
			doc.arts.map((a) => item('art', 'art', a, [el('grade', a.grade)]))
		),
		box(
			'enhancements',
			doc.enhancements.map((e) => item('enhancement', 'enhancement', e, [el('grade', e.grade)]))
		),
		box(
			'initiationgrades',
			doc.initiationGrades.map((g) =>
				box('initiationgrade', [
					el('guid', g.id),
					el('grade', g.grade),
					el('res', g.technomancer),
					el('group', g.group),
					el('ordeal', g.ordeal),
					el('schooling', g.schooling)
				])
			)
		),
		box(
			'spirits',
			doc.spirits.map((s) =>
				box('spirit', [
					el('guid', s.id),
					el('name', s.name),
					el('crittername', s.crittername),
					el('type', s.kind),
					el('force', s.force),
					el('services', s.services),
					el('bound', s.bound),
					el('fettered', s.fettered),
					el('notes', s.notes)
				])
			)
		),
		box(
			'foci',
			doc.foci.map((f) => box('focus', [el('guid', f.target), el('gearid', f.gearId)]))
		),
		box(
			'stackedfoci',
			doc.stackedFoci.map((f) =>
				box('stackedfocus', [
					el('guid', f.id),
					el('gearid', f.gearId),
					el('bonded', f.bonded),
					f.gear.length
						? gears(f.gear)
						: box(
								'gears',
								f.gearIds.map((g) => box('gear', [el('guid', g)]))
							)
				])
			)
		),
		tradition,
		box(
			'mentorspirits',
			doc.mentorSpirits.map((m) =>
				item('mentorspirit', 'mentorSpirit', m, mentorChoices(m, recordOf('mentorSpirit', m)))
			)
		),
		box('armors', armorEls),
		box('weapons', weaponEls),
		box('cyberwares', doc.cyberware.map(cyberware)),
		box('vehicles', vehicleEls),
		gears([...doc.gear, ...clipGear]),
		box(
			'drugs',
			doc.drugs.map((d) =>
				item('drug', 'drug', d, [
					el('quantity', d.qty),
					el('grade', d.grade),
					box(
						'drugcomponents',
						d.components.map((c) =>
							item('drugcomponent', 'drugComponent', c, [el('level', c.level)])
						)
					)
				])
			)
		),
		sections.gear,
		sections.armor,
		sections.weapons,
		sections.vehicles,
		box(
			'contacts',
			doc.contacts.map((c) =>
				box('contact', [
					el('guid', c.id),
					el('name', c.name),
					el('role', c.role),
					el('location', c.location),
					el('connection', c.connection),
					el('loyalty', c.loyalty),
					el('type', c.type),
					el('group', c.group),
					el('family', c.family),
					el('blackmail', c.blackmail),
					el('free', c.free),
					// Chummer has one text for a contact, so what the GM says about it goes in there too.
					el('notes', [c.about, c.notes].filter(Boolean).join('\n\n') || undefined)
				])
			)
		),
		box(
			'lifestyles',
			doc.lifestyles.map((l) =>
				item('lifestyle', 'lifestyle', l, [
					el('baselifestyle', l.baseLifestyle),
					el('months', l.months),
					el('roommates', l.roommates),
					el('percentage', l.percentage),
					el('primarytenant', l.primaryTenant),
					el('splitcostwithroommates', l.splitCost),
					el('trustfund', l.trustFund),
					el('type', l.styleType),
					el('area', l.area),
					el('comforts', l.comforts),
					el('security', l.security),
					el('bonuslp', l.bonusLP),
					box(
						'lifestylequalities',
						l.qualities.map((q) =>
							item('lifestylequality', 'lifestyleQuality', q, [
								el('lifestylequalitysource', q.builtIn ? 'BuiltIn' : 'Selected'),
								// LifestyleQuality.Create: ConvertToLifestyleQualityType(category); Load
								// reads only <lifestylequalitytype>.
								el(
									'lifestylequalitytype',
									lifestyleQualityType(
										q.category ?? textOf(recordOf('lifestyleQuality', q), 'category') ?? ''
									)
								),
								el('free', q.free)
							])
						)
					)
				])
			)
		),
		box(
			'expenses',
			doc.expenses.map((e) =>
				box('expense', [
					el('guid', newId()),
					el('date', e.date),
					el('amount', e.amount),
					el('reason', e.reason),
					el('type', e.type),
					el('refund', e.refund),
					...(e.forceCareerVisible ? [el('forcecareervisible', true)] : []),
					e.undo
						? box('undo', [
								el(e.type === 'Nuyen' ? 'nuyentype' : 'karmatype', e.undo.kind),
								el('objectid', e.undo.objectId),
								el('extra', e.undo.extra),
								...(e.undo.qty !== undefined ? [el('qty', e.undo.qty)] : [])
							])
						: undefined
				])
			)
		),
		box(
			'calendar',
			doc.calendar.map((w) =>
				box('week', [
					el('guid', w.id),
					el('year', w.year),
					el('month', w.month),
					el('week', w.week),
					el('notes', w.notes)
				])
			)
		),
		box('improvements', improvementEls),
		box(
			'limitmodifiers',
			doc.limitModifiers.map((m) =>
				box('limitmodifier', [
					el('guid', GUID.test(m.id) ? m.id : newId()),
					el('name', m.name),
					el('limit', m.limit),
					el('bonus', m.bonus),
					el('condition', m.condition),
					el('candelete', true),
					el('notes', m.notes)
				])
			)
		),
		box(
			'sustainedobjects',
			doc.sustained.map((o) =>
				box('sustainedobject', [
					el('linkedobject', o.objectId),
					el('linkedobjecttype', o.kind),
					el('force', o.force),
					el('nethits', o.netHits),
					el('self', o.self)
				])
			)
		),
		box(
			'sources',
			doc.sources.filter((s) => !s.startsWith('custom:')).map((s) => el('source', s))
		),
		box(
			'customdatadirectorynames',
			doc.sources
				.filter((s) => s.startsWith('custom:'))
				.map((s) => el('directoryname', s.slice('custom:'.length)))
		)
	]);
	return serializeXml(character);
}

/**
 * Port of MentorSpirit.cs: Save: each chosen choice's bonus (<choice1>) and the value it selected
 * (<extrachoice1>).
 */
function mentorChoices(
	m: { choices?: Record<string, string> },
	record: XmlNodeJson | undefined
): El[] {
	const options = childNodes(childNode(record, 'choices'), 'choice');
	const out: El[] = [];
	for (const k of ['1', '2']) {
		const name = m.choices?.[`choice${k}`];
		const option = name ? options.find((o) => textOf(o, 'name') === name) : undefined;
		const bonus = childNode(option, 'bonus');
		if (bonus) out.push({ n: `choice${k}`, c: (bonus.c ?? []).map(fromJson) });
		out.push(el(`extrachoice${k}`, m.choices?.[`extra${k}`]));
	}
	return out;
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const OVERCLOCKED: Record<string, string> = {
	attack: 'Attack',
	sleaze: 'Sleaze',
	dataProcessing: 'Data Processing',
	firewall: 'Firewall'
};
const overclocked = (v: string | undefined) => (v ? (OVERCLOCKED[v] ?? 'None') : 'None');

const childNodes = (n: XmlNodeJson | undefined, name: string): XmlNodeJson[] =>
	n?.c?.filter((c) => c.n === name) ?? [];
