// SPDX-License-Identifier: GPL-3.0-or-later
// Map a saved character's XML to the character document, one function per collection.
// Field names follow Chummer/Backend/Characters/Character.cs: Save and each item's Save method.
import {
	ATTRIBUTE_NAMES,
	BUILD_METHODS,
	CHARACTER_SCHEMA_VERSION,
	type CharacterInput,
	type Cyberware,
	type Gear,
	type Weapon,
	type WeaponClip
} from '@chummer/engine';
import { rtfToMarkdown, rtfToPlainText } from './rich-text.ts';
import {
	bool,
	child,
	EMPTY_GUID,
	int,
	isGuid,
	list,
	num,
	opt,
	sourceIdOf,
	text,
	type Node
} from './xml.ts';

/** Character.EssenceAtSpecialStart; decimal.MinValue (no special attribute yet) means unset. */
function essenceAtSpecialStart(ch: Node): number | undefined {
	const v = num(ch, 'essenceatspecialstart', Number.NaN);
	return Number.isFinite(v) && v > -1e9 ? v : undefined;
}

export interface MapContext {
	/** Name of a data record by id, for skills that are saved by id alone. */
	recordName?: (file: string, id: string) => string | undefined;
	/** Called for anything that could not be read as saved. */
	warn: (message: string) => void;
	/** A new id for items saved without one. */
	newId: () => string;
	/** Filled in with each item's saved XML, by item id. */
	nodes?: Map<string, Node>;
	/** Clips whose loaded rounds are a gear item, resolved once all gear is read. */
	clips?: { clip: WeaponClip; gearId: string; moved: boolean }[];
}

type Input = CharacterInput;
type Item = {
	discounted?: boolean;
	stolen?: boolean;
	id: string;
	sourceId: string;
	name: string;
	category?: string;
	extra?: string;
	source?: string;
	page?: string;
	notes?: string;
};

const usedIds = new WeakMap<MapContext, Set<string>>();

/**
 * An item's instance id: its saved guid, unless that is missing, the empty guid (some files save
 * every spirit with it) or already taken; then a new one.
 */
function instanceId(guid: string | undefined, ctx: MapContext): string {
	let used = usedIds.get(ctx);
	if (!used) usedIds.set(ctx, (used = new Set()));
	const id = isGuid(guid) && guid !== EMPTY_GUID ? guid.toLowerCase() : '';
	const out = id && !used.has(id) ? id : ctx.newId();
	used.add(out);
	return out;
}

function item(n: Node, ctx: MapContext): Item {
	const guid = text(n, 'guid')?.trim();
	const id = instanceId(guid, ctx);
	ctx.nodes?.set(id, n);
	return {
		id,
		sourceId: sourceIdOf(n),
		name: text(n, 'name') ?? '',
		category: opt(n, 'category'),
		extra: opt(n, 'extra'),
		source: opt(n, 'source'),
		page: opt(n, 'page'),
		notes: opt(n, 'notes'),
		...(bool(n, 'discountedcost') ? { discounted: true } : {}),
		...(bool(n, 'stolen') ? { stolen: true } : {})
	};
}

// --- Identity, metatype, priorities and attributes ---------------------------------------------

function buildMethod(ch: Node, ctx: MapContext): Input['buildMethod'] {
	const m = text(ch, 'buildmethod') ?? 'Priority';
	if ((BUILD_METHODS as readonly string[]).includes(m)) return m as Input['buildMethod'];
	ctx.warn(`Unknown build method "${m}", using Karma`);
	return 'Karma';
}

const IDENTITY: Record<string, string> = {
	name: 'name',
	alias: 'alias',
	playerName: 'playername',
	sex: 'sex',
	age: 'age',
	eyes: 'eyes',
	hair: 'hair',
	skin: 'skin',
	height: 'height',
	weight: 'weight',
	description: 'description',
	background: 'background',
	concept: 'concept',
	notes: 'notes',
	gameNotes: 'gamenotes',
	primaryArm: 'primaryarm'
};

function identity(ch: Node): NonNullable<Input['identity']> {
	const out: Record<string, string> = {};
	for (const [key, tag] of Object.entries(IDENTITY)) out[key] = text(ch, tag) ?? '';
	// Chummer edits these as rich text (CharacterCareer.Designer.cs: RtfEditor).
	for (const key of ['concept', 'description', 'background']) out[key] = rtfToPlainText(out[key]!);
	for (const key of ['notes', 'gameNotes']) out[key] = rtfToMarkdown(out[key]!);
	if (!out.primaryArm) out.primaryArm = 'Right';
	return out as NonNullable<Input['identity']>;
}

/** "B,3" -> "B". */
const priorityLetter = (s: string | undefined) => s?.split(',')[0]?.trim() || undefined;

function priorities(ch: Node): Input['priorities'] {
	const method = text(ch, 'buildmethod');
	if (method !== 'Priority' && method !== 'SumtoTen') return undefined;
	// <priorityskills> appears twice: the priority letter, then the talent's chosen skills.
	const skillNodes = ch.c?.filter((c) => c.n === 'priorityskills') ?? [];
	const letterNode = skillNodes.find((n) => !n.c?.length);
	const talentSkills = skillNodes.flatMap(
		(n) => n.c?.filter((c) => c.n === 'priorityskill').map((c) => c.t ?? '') ?? []
	);
	return {
		metatype: priorityLetter(text(ch, 'prioritymetatype')),
		attributes: priorityLetter(text(ch, 'priorityattributes')),
		special: priorityLetter(text(ch, 'priorityspecial')),
		skills: priorityLetter(letterNode?.t),
		resources: priorityLetter(text(ch, 'priorityresources')),
		talent: opt(ch, 'prioritytalent'),
		talentSkills: talentSkills.filter(Boolean)
	};
}

function metatype(ch: Node): Input['metatype'] {
	const variant = opt(ch, 'metavariant');
	const variantId = opt(ch, 'metavariantid');
	return {
		sourceId: isGuid(opt(ch, 'metatypeid')) ? opt(ch, 'metatypeid')!.toLowerCase() : '',
		name: text(ch, 'metatype') ?? 'Human',
		category: opt(ch, 'metatypecategory') ?? 'Metahuman',
		metavariant: variant
			? { sourceId: isGuid(variantId) ? variantId.toLowerCase() : '', name: variant }
			: undefined
	};
}

/** Special attributes whose saved metatype minimum is kept. */
const SAVED_MINIMUM = new Set(['MAG', 'MAGAdept', 'RES', 'DEP']);

function attributes(ch: Node): Input['attributes'] {
	const out: NonNullable<Input['attributes']> = {};
	for (const a of list(ch, 'attributes', 'attribute')) {
		const name = text(a, 'name') as (typeof ATTRIBUTE_NAMES)[number];
		if (!(ATTRIBUTE_NAMES as readonly string[]).includes(name)) continue;
		// Shapeshifters save a second set for their other form; the first one wins.
		if (out[name]) continue;
		out[name] = { base: int(a, 'base'), karma: int(a, 'karma') };
		// Port of Attribute.Core.cs: Load, which keeps the saved <metatypemin>; see attributeChoice.
		const min = text(a, 'metatypemin');
		if (SAVED_MINIMUM.has(name) && min !== undefined && /^-?\d+$/.test(min.trim()))
			out[name].metatypeMin = int(a, 'metatypemin');
	}
	return out;
}

// --- Skills ----------------------------------------------------------------------------------

function specializations(n: Node) {
	return list(n, 'specs', 'spec').map((s) => ({
		name: text(s, 'name') ?? '',
		free: bool(s, 'free'),
		expertise: bool(s, 'expertise')
	}));
}

function skills(ch: Node, ctx: MapContext) {
	const section = child(ch, 'newskills');
	const active: NonNullable<Input['skills']> = [];
	const knowledge: NonNullable<Input['knowledgeSkills']> = [];
	const knowledgeNodes = new Set(list(section, 'knoskills', 'skill'));
	for (const s of [...list(section, 'skills', 'skill'), ...knowledgeNodes]) {
		const suid = sourceIdOf(s);
		// Files before 5.188 have no <isknowledge>; their knowledge skills sit in <knoskills>.
		if (bool(s, 'isknowledge') || knowledgeNodes.has(s)) {
			const guid = text(s, 'guid');
			knowledge.push({
				id: instanceId(guid, ctx),
				sourceId: suid,
				name: text(s, 'name') ?? (suid ? (ctx.recordName?.('skills.xml', suid) ?? '') : ''),
				type: text(s, 'type') ?? 'Academic',
				base: int(s, 'base'),
				karma: int(s, 'karma'),
				native: bool(s, 'isnativelanguage'),
				...(bool(s, 'buywithkarma') ? { buyWithKarma: true } : {}),
				specializations: specializations(s)
			});
			continue;
		}
		let name = suid ? ctx.recordName?.('skills.xml', suid) : undefined;
		if (!name) {
			name = text(s, 'name') ?? suid;
			if (suid) ctx.warn(`Skill ${suid} is not in the ruleset`);
		}
		// Exotic skills keep what they are for in <specific>.
		const specific = opt(s, 'specific');
		active.push({
			sourceId: suid,
			name: specific ? `${name} (${specific})` : name,
			base: int(s, 'base'),
			karma: int(s, 'karma'),
			...(bool(s, 'buywithkarma') ? { buyWithKarma: true } : {}),
			specializations: specializations(s)
		});
	}
	const groups = list(section, 'groups', 'group').map((g) => ({
		name: text(g, 'name') ?? '',
		base: int(g, 'base'),
		karma: int(g, 'karma')
	}));
	return { skills: active, knowledgeSkills: knowledge, skillGroups: groups };
}

// --- Qualities and magic ---------------------------------------------------------------------

const QUALITY_TYPES = ['Positive', 'Negative', 'LifeModule'] as const;

function qualities(ch: Node, ctx: MapContext): NonNullable<Input['qualities']> {
	return list(ch, 'qualities', 'quality').map((q) => {
		const type = text(q, 'qualitytype') ?? 'Positive';
		return {
			...item(q, ctx),
			type: (QUALITY_TYPES as readonly string[]).includes(type)
				? (type as (typeof QUALITY_TYPES)[number])
				: 'Positive',
			origin: text(q, 'qualitysource') ?? 'Selected',
			contributesToLimit: bool(q, 'contributetolimit', true),
			contributesToBP: bool(q, 'contributetobp', true),
			// Port of AddImprovementCollection.cs: AddQuality: a quality an item adds without
			// contributetobp="True" is saved with a BP of 0 and costs nothing.
			free:
				bool(q, 'free') ||
				(text(q, 'qualitysource') === 'Improvement' && num(q, 'bp', Number.NaN) === 0)
		};
	});
}

function magic(ch: Node, ctx: MapContext) {
	const spells = list(ch, 'spells', 'spell').map((s) => ({
		...item(s, ctx),
		limited: bool(s, 'limited'),
		extended: bool(s, 'extended'),
		alchemical: bool(s, 'alchemical'),
		freeBonus: bool(s, 'freebonus'),
		grade: int(s, 'grade')
	}));
	const powers = list(ch, 'powers', 'power').map((p) => ({
		...item(p, ctx),
		rating: int(p, 'rating', 1),
		discountedAdeptWay: bool(p, 'discounted'),
		discountedGeas: bool(p, 'discountedgeas')
	}));
	const complexForms = list(ch, 'complexforms', 'complexform').map((c) => ({
		...item(c, ctx),
		grade: int(c, 'grade')
	}));
	const aiPrograms = list(ch, 'aiprograms', 'aiprogram').map((p) => ({
		...item(p, ctx),
		// Programs the character cannot delete were granted, and cost no karma.
		free: !bool(p, 'candelete', true)
	}));
	const critterPowers = list(ch, 'critterpowers', 'critterpower').map((p) => ({
		...item(p, ctx),
		rating: int(p, 'rating'),
		// CHUMMER: critter powers that count toward the power limit were bought.
		free: !bool(p, 'counttowardslimit', true),
		grade: int(p, 'grade')
	}));
	const martialArts = list(ch, 'martialarts', 'martialart').map((m) => ({
		...item(m, ctx),
		free: bool(m, 'isquality'),
		techniques: list(m, 'martialarttechniques', 'martialarttechnique').map((t) => item(t, ctx))
	}));
	const metamagics = list(ch, 'metamagics', 'metamagic').map((m) => ({
		...item(m, ctx),
		kind: text(m, 'improvementsource') === 'Echo' ? ('Echo' as const) : ('Metamagic' as const),
		grade: int(m, 'grade'),
		paidWithKarma: bool(m, 'paidwithkarma')
	}));
	const arts = list(ch, 'arts', 'art').map((a) => ({ ...item(a, ctx), grade: int(a, 'grade') }));
	const enhancements = list(ch, 'enhancements', 'enhancement').map((e) => ({
		...item(e, ctx),
		grade: int(e, 'grade')
	}));
	const initiationGrades = list(ch, 'initiationgrades', 'initiationgrade').map((g) => {
		const guid = text(g, 'guid');
		return {
			id: instanceId(guid, ctx),
			grade: int(g, 'grade'),
			technomancer: bool(g, 'res'),
			group: bool(g, 'group'),
			ordeal: bool(g, 'ordeal'),
			schooling: bool(g, 'schooling')
		};
	});
	const spirits = list(ch, 'spirits', 'spirit').map((s) => {
		const guid = text(s, 'guid');
		return {
			id: instanceId(guid, ctx),
			name: text(s, 'name') ?? '',
			crittername: opt(s, 'crittername'),
			kind: text(s, 'type') === 'Sprite' ? ('Sprite' as const) : ('Spirit' as const),
			force: int(s, 'force', 1),
			services: int(s, 'services'),
			bound: bool(s, 'bound', true),
			fettered: bool(s, 'fettered'),
			notes: opt(s, 'notes')
		};
	});
	const foci = list(ch, 'foci', 'focus').map((f) => ({
		gearId: (text(f, 'gearid') ?? '').toLowerCase(),
		target: text(f, 'guid') ?? ''
	}));
	const stackedFoci = list(ch, 'stackedfoci', 'stackedfocus').map((f) => {
		const guid = text(f, 'guid');
		return {
			id: instanceId(guid, ctx),
			gearId: (text(f, 'gearid') ?? '').toLowerCase(),
			bonded: bool(f, 'bonded'),
			gearIds: list(f, 'gears', 'gear').map((g) => (text(g, 'guid') ?? '').toLowerCase()),
			// StackedFocus.Save writes each stacked focus whole.
			gear: list(f, 'gears', 'gear')
				.filter((g) => text(g, 'name'))
				.map((g) => gear(g, ctx))
		};
	});
	const t = child(ch, 'tradition');
	const tradition =
		t && (text(t, 'name') ?? '') !== ''
			? {
					sourceId: sourceIdOf(t),
					name: text(t, 'name') ?? '',
					drain: opt(t, 'drain'),
					spirits: {
						combat: opt(t, 'spiritcombat'),
						detection: opt(t, 'spiritdetection'),
						health: opt(t, 'spirithealth'),
						illusion: opt(t, 'spiritillusion'),
						manipulation: opt(t, 'spiritmanipulation')
					},
					stream: text(t, 'traditiontype') === 'RES'
				}
			: legacyTradition(ch);
	const mentorSpirits = list(ch, 'mentorspirits', 'mentorspirit').map((m) => {
		const choices: Record<string, string> = {};
		const c1 = opt(m, 'extrachoice1');
		const c2 = opt(m, 'extrachoice2');
		// The selected values; linking works out which choice of the mentor each one was.
		if (c1) choices.extra1 = c1;
		if (c2) choices.extra2 = c2;
		return { ...item(m, ctx), choices: Object.keys(choices).length ? choices : undefined };
	});
	return {
		spells,
		powers,
		complexForms,
		aiPrograms,
		critterPowers,
		martialArts,
		metamagics,
		arts,
		enhancements,
		initiationGrades,
		spirits,
		foci,
		stackedFoci,
		tradition,
		mentorSpirits
	};
}

// --- Equipment -------------------------------------------------------------------------------

type GearInput = Gear;

function gear(n: Node, ctx: MapContext): GearInput {
	return {
		...item(n, ctx),
		rating: int(n, 'rating'),
		qty: num(n, 'qty', 1),
		equipped: bool(n, 'equipped', true),
		wirelessOn: bool(n, 'wirelesson'),
		location: opt(n, 'location'),
		// Gear.IncludedInParent: gear that came with its parent saves the parent's id.
		includedInParent: bool(n, 'includedinparent') || !!opt(n, 'parentid'),
		bonded: bool(n, 'bonded'),
		...matrixFields(n),
		children: list(n, 'children', 'gear').map((g) => gear(g, ctx))
	};
}

const OVERCLOCKED: Record<string, string> = {
	Attack: 'attack',
	Sleaze: 'sleaze',
	'Data Processing': 'dataProcessing',
	Firewall: 'firewall'
};

/**
 * Port of Gear.cs: Load for the matrix fields. A device with an attribute array keeps its
 * (possibly swapped) attributes; other devices read theirs from the rules data.
 */
function matrixFields(n: Node): Partial<Gear> {
	const out: Partial<Gear> = {};
	if (opt(n, 'attributearray'))
		out.matrixAttributes = {
			attack: text(n, 'attack') ?? '',
			sleaze: text(n, 'sleaze') ?? '',
			dataProcessing: text(n, 'dataprocessing') ?? '',
			firewall: text(n, 'firewall') ?? ''
		};
	const oc = OVERCLOCKED[text(n, 'overclocked') ?? ''];
	if (oc) out.overclocked = oc;
	const filled = int(n, 'matrixcmfilled');
	if (filled > 0) out.matrixCMFilled = filled;
	if (bool(n, 'active')) out.activeCommlink = true;
	if (bool(n, 'homenode')) out.homeNode = true;
	return out;
}

const gears = (n: Node, ctx: MapContext) => list(n, 'gears', 'gear').map((g) => gear(g, ctx));

type CyberwareInput = Cyberware;

function cyberware(n: Node, ctx: MapContext): CyberwareInput {
	return {
		...item(n, ctx),
		kind: text(n, 'improvementsource') === 'Bioware' ? 'Bioware' : 'Cyberware',
		grade: opt(n, 'grade') ?? 'Standard',
		rating: int(n, 'rating'),
		location: opt(n, 'location'),
		includedInParent: bool(n, 'includedinparent') || !!opt(n, 'parentid'),
		essenceDiscount: num(n, 'essdiscount'),
		prototypeTranshuman: bool(n, 'prototypetranshuman'),
		limbStrength: child(n, 'str') ? int(n, 'str') : undefined,
		limbAgility: child(n, 'agi') ? int(n, 'agi') : undefined,
		wirelessOn: bool(n, 'wirelesson'),
		children: list(n, 'children', 'cyberware').map((c) => cyberware(c, ctx)),
		gear: gears(n, ctx)
	};
}

type WeaponInput = Weapon;

function weapon(n: Node, ctx: MapContext): WeaponInput {
	return {
		...item(n, ctx),
		equipped: bool(n, 'equipped', true),
		location: opt(n, 'location'),
		activeAmmo: opt(n, 'activeammo'),
		// A weapon an item added (cyberware, gear) points at it by <parentid> and costs nothing.
		includedInParent: bool(n, 'included') || bool(n, 'includedinparent') || !!opt(n, 'parentid'),
		// Weapon.Cyberware weapons save the id of the cyberware they belong to as <parentid>.
		cyberwareId: bool(n, 'cyberware') ? opt(n, 'parentid') : undefined,
		wirelessOn: bool(n, 'wirelesson'),
		accessories: list(n, 'accessories', 'accessory').map((a) => ({
			...item(a, ctx),
			mount: opt(a, 'mount'),
			extraMount: opt(a, 'extramount'),
			rating: int(a, 'rating'),
			equipped: bool(a, 'equipped', true),
			includedInParent: bool(a, 'included'),
			wirelessOn: bool(a, 'wirelesson'),
			gear: gears(a, ctx)
		})),
		underbarrel: list(n, 'underbarrel', 'weapon').map((w) => weapon(w, ctx)),
		...clips(n, ctx)
	};
}

const OLD_CLIPS = ['', '2', '3', '4', '5', '6', '7', '8'];

/**
 * Port of Chummer/Backend/Equipment/Weapon.cs: Load (clips) and Clip.Load. Newer files save
 * <clips> with the id of the loaded gear, which stays in the character's gear list; older files
 * save ammoremaining and ammoloaded per clip, pointing at a stock of ammunition.
 */
function clips(n: Node, ctx: MapContext): Pick<WeaponInput, 'clips' | 'activeClip'> {
	const out: WeaponClip[] = [];
	const saved = list(n, 'clips', 'clip');
	if (saved.length) {
		for (const c of saved) {
			const clip: WeaponClip = { rounds: int(c, 'count') };
			const id = text(c, 'id')?.trim();
			if (id && !/^0{8}-/.test(id)) ctx.clips?.push({ clip, gearId: id, moved: true });
			out.push(clip);
		}
		return { clips: out, activeClip: Math.max(0, int(n, 'activeammoslot', 1) - 1) };
	}
	for (const k of OLD_CLIPS) {
		const rounds = int(n, `ammoremaining${k}`);
		const id = text(n, `ammoloaded${k}`)?.trim();
		if (rounds <= 0 || !id || /^0{8}-/.test(id)) continue;
		const clip: WeaponClip = { rounds };
		ctx.clips?.push({ clip, gearId: id, moved: false });
		out.push(clip);
	}
	return { clips: out, activeClip: 0 };
}

/** Put each clip's loaded gear into the clip: moved out of the gear list, or copied from stock. */
function resolveClips(lists: GearInput[][], pending: NonNullable<MapContext['clips']>) {
	const find = (list: GearInput[], id: string): { list: GearInput[]; g: GearInput } | undefined => {
		for (const g of list) {
			if (g.id === id) return { list, g };
			const inner = find(g.children, id);
			if (inner) return inner;
		}
		return undefined;
	};
	for (const p of pending) {
		const hit = lists.map((l) => find(l, p.gearId)).find(Boolean);
		if (!hit) continue;
		if (p.moved) hit.list.splice(hit.list.indexOf(hit.g), 1);
		p.clip.ammo = { ...structuredClone(hit.g), qty: p.clip.rounds };
	}
}

const weapons = (n: Node, ctx: MapContext) =>
	list(n, 'weapons', 'weapon').map((w) => weapon(w, ctx));

function vehicleMod(m: Node, ctx: MapContext) {
	return {
		...item(m, ctx),
		rating: int(m, 'rating'),
		includedInParent: bool(m, 'included'),
		equipped: bool(m, 'equipped', true),
		weapons: weapons(m, ctx),
		cyberware: list(m, 'cyberwares', 'cyberware').map((c) => cyberware(c, ctx))
	};
}

function equipment(ch: Node, ctx: MapContext) {
	const armor = list(ch, 'armors', 'armor').map((a) => ({
		...item(a, ctx),
		rating: int(a, 'rating'),
		equipped: bool(a, 'equipped', true),
		location: opt(a, 'location'),
		wirelessOn: bool(a, 'wirelesson'),
		mods: list(a, 'armormods', 'armormod').map((m) => ({
			...item(m, ctx),
			rating: int(m, 'rating'),
			equipped: bool(m, 'equipped', true),
			includedInParent: bool(m, 'included'),
			wirelessOn: bool(m, 'wirelesson'),
			gear: gears(m, ctx)
		})),
		gear: gears(a, ctx)
	}));
	// Port of WeaponMount.cs: LoadCoreAsync: weapons past the mount's capacity (<weaponcapacity>,
	// 1 unless saved) go to the character's own weapons, so they cost what they cost there.
	const overflow: ReturnType<typeof weapons> = [];
	const mounted = (w: Node) => {
		const all = weapons(w, ctx);
		const capacity = num(w, 'weaponcapacity', 1);
		for (const extra of all.slice(capacity)) {
			ctx.warn(
				`${extra.name} did not fit its weapon mount (${text(w, 'name') ?? ''}) and was moved to the character's weapons, as Chummer does.`
			);
			overflow.push(extra);
		}
		return all.slice(0, capacity);
	};
	const vehicles = list(ch, 'vehicles', 'vehicle').map((v) => ({
		...item(v, ctx),
		location: opt(v, 'location'),
		mods: list(v, 'mods', 'mod').map((m) => vehicleMod(m, ctx)),
		weaponMounts: list(v, 'weaponmounts', 'weaponmount').map((w) => ({
			...item(w, ctx),
			includedInParent: bool(w, 'included'),
			options: list(w, 'weaponmountoptions', 'weaponmountoption').map((o) => ({
				sourceId: sourceIdOf(o),
				name: text(o, 'name') ?? ''
			})),
			weapons: mounted(w),
			mods: list(w, 'mods', 'mod').map((m) => vehicleMod(m, ctx))
		})),
		weapons: weapons(v, ctx),
		gear: gears(v, ctx),
		physicalCMFilled: int(v, 'physicalcmfilled'),
		matrixCMFilled: int(v, 'matrixcmfilled')
	}));
	const drugs = list(ch, 'drugs', 'drug').map((d) => ({
		...item(d, ctx),
		// Drug.Save writes <quantity>; older exports of ours wrote <qty>.
		qty: num(d, child(d, 'quantity') ? 'quantity' : 'qty', 1),
		grade: opt(d, 'grade') ?? 'Standard',
		// The dose is active while the drug's improvements are enabled.
		active: list(ch, 'improvements', 'improvement').some(
			(i) =>
				text(i, 'improvementsource') === 'Drug' &&
				text(i, 'sourcename') === text(d, 'guid') &&
				(/^\d+$/.test(text(i, 'enabled') ?? '') ? int(i, 'enabled') > 0 : bool(i, 'enabled', true))
		),
		components: list(d, 'drugcomponents', 'drugcomponent').map((c) => ({
			...item(c, ctx),
			level: int(c, 'level')
		}))
	}));
	const locations = (section: string) =>
		list(ch, section, 'location')
			.map((l) => text(l, 'name') ?? '')
			.filter(Boolean);
	return {
		armor,
		weapons: [...weapons(ch, ctx), ...overflow],
		cyberware: list(ch, 'cyberwares', 'cyberware').map((c) => cyberware(c, ctx)),
		gear: gears(ch, ctx),
		vehicles,
		drugs,
		locations: {
			gear: locations('gearlocations'),
			armor: locations('armorlocations'),
			weapons: locations('weaponlocations'),
			vehicles: locations('vehiclelocations')
		}
	};
}

/** Port of Lifestyle.ConvertToLifestyleType. */
function lifestyleType(s: string | undefined): 'Standard' | 'Advanced' | 'BoltHole' | 'Safehouse' {
	switch (s?.toUpperCase()) {
		case 'BOLTHOLE':
			return 'BoltHole';
		case 'SAFEHOUSE':
			return 'Safehouse';
		case 'ADVANCED':
			return 'Advanced';
		default:
			return 'Standard';
	}
}

// --- Contacts, lifestyles, expenses and custom improvements ---------------------------------------

function life(ch: Node, ctx: MapContext) {
	const contacts = list(ch, 'contacts', 'contact').map((c) => {
		const guid = text(c, 'guid');
		const type = (text(c, 'type') ?? 'Contact') as 'Contact' | 'Enemy' | 'Pet';
		return {
			id: instanceId(guid, ctx),
			name: text(c, 'name') ?? '',
			role: text(c, 'role') ?? '',
			location: text(c, 'location') ?? '',
			connection: int(c, 'connection', 1),
			loyalty: int(c, 'loyalty', 1),
			type: (type === 'Enemy' || type === 'Pet' ? type : 'Contact') as 'Contact' | 'Enemy' | 'Pet',
			group: bool(c, 'group'),
			family: bool(c, 'family'),
			blackmail: bool(c, 'blackmail'),
			free: bool(c, 'free'),
			notes: opt(c, 'notes')
		};
	});
	const lifestyles = list(ch, 'lifestyles', 'lifestyle').map((l) => ({
		...item(l, ctx),
		name: text(l, 'name') || text(l, 'baselifestyle') || '',
		baseLifestyle: text(l, 'baselifestyle') ?? '',
		months: int(l, 'months', 1),
		roommates: int(l, 'roommates'),
		percentage: num(l, 'percentage', 100),
		primaryTenant: bool(l, 'primarytenant', true),
		// Port of Lifestyle.Load: older files have only primarytenant, or neither.
		splitCost:
			text(l, 'splitcostwithroommates') !== undefined
				? bool(l, 'splitcostwithroommates')
				: text(l, 'primarytenant') !== undefined
					? !bool(l, 'primarytenant')
					: int(l, 'roommates') > 0,
		trustFund: bool(l, 'trustfund'),
		styleType: lifestyleType(text(l, 'type')),
		comforts: int(l, 'comforts'),
		area: int(l, 'area'),
		security: int(l, 'security'),
		bonusLP: int(l, 'bonuslp'),
		qualities: list(l, 'lifestylequalities', 'lifestylequality').map((q) => ({
			...item(q, ctx),
			builtIn: text(q, 'lifestylequalitysource') === 'BuiltIn',
			free: bool(q, 'free')
		}))
	}));
	const expenses = list(ch, 'expenses', 'expense').map((e) => {
		const undo = child(e, 'undo');
		const nuyen = text(e, 'type') === 'Nuyen';
		const kind = opt(undo, nuyen ? 'nuyentype' : 'karmatype');
		return {
			date: text(e, 'date') ?? '',
			amount: num(e, 'amount'),
			reason: text(e, 'reason') ?? '',
			type: nuyen ? ('Nuyen' as const) : ('Karma' as const),
			refund: bool(e, 'refund'),
			...(bool(e, 'forcecareervisible') ? { forceCareerVisible: true } : {}),
			// Entries added by hand have no object to undo, only their kind.
			undo:
				undo && kind && (opt(undo, 'objectid') || kind === 'ManualAdd' || kind === 'ManualSubtract')
					? {
							kind,
							objectId: text(undo, 'objectid') ?? '',
							extra: opt(undo, 'extra'),
							qty: child(undo, 'qty') ? num(undo, 'qty') : undefined
						}
					: undefined
		};
	});
	const calendar = list(ch, 'calendar', 'week').map((w) => {
		const guid = text(w, 'guid');
		return {
			id: instanceId(guid, ctx),
			year: int(w, 'year'),
			month: int(w, 'month'),
			week: int(w, 'week'),
			notes: text(w, 'notes') ?? ''
		};
	});
	// Drug.FinalizeDrugImprovements marks a drug's improvements custom: they belong to the drug.
	const customImprovements = list(ch, 'improvements', 'improvement')
		.filter((i) => bool(i, 'custom') && text(i, 'improvementsource') !== 'Drug')
		.map((i) => ({
			id: text(i, 'sourcename') || ctx.newId(),
			type: text(i, 'improvementttype') ?? '',
			improvedName: text(i, 'improvedname') ?? '',
			value: num(i, 'val'),
			min: int(i, 'min'),
			max: int(i, 'max'),
			augmented: num(i, 'aug'),
			augmentedMax: int(i, 'augmax'),
			rating: int(i, 'rating', 1),
			uniqueName: opt(i, 'unique'),
			condition: opt(i, 'condition'),
			group: opt(i, 'customgroup'),
			name: text(i, 'customname') ?? '',
			// Improvement.Save writes a count (1 or 0); older files write True or False.
			enabled: /^\d+$/.test(text(i, 'enabled') ?? '')
				? int(i, 'enabled') > 0
				: bool(i, 'enabled', true),
			notes: opt(i, 'notes')
		}));
	// Port of LimitModifier.cs: Load: the ones the user added can be deleted (candelete); the rest
	// come from item bonuses, which the engine recreates.
	const limitModifiers = list(ch, 'limitmodifiers', 'limitmodifier')
		.filter((m) => bool(m, 'candelete'))
		.filter((m) => ['Physical', 'Mental', 'Social', 'Astral'].includes(text(m, 'limit') ?? ''))
		.map((m) => ({
			id: instanceId(text(m, 'guid'), ctx),
			name: text(m, 'name') ?? '',
			limit: text(m, 'limit') as 'Physical' | 'Mental' | 'Social' | 'Astral',
			bonus: int(m, 'bonus'),
			condition: text(m, 'condition') ?? '',
			notes: opt(m, 'notes')
		}));
	// Port of SustainedObject.cs: Load.
	const sustained = list(ch, 'sustainedobjects', 'sustainedobject')
		.filter((o) =>
			['Spell', 'ComplexForm', 'CritterPower'].includes(text(o, 'linkedobjecttype') ?? '')
		)
		.map((o) => ({
			id: ctx.newId(),
			kind: text(o, 'linkedobjecttype') as 'Spell' | 'ComplexForm' | 'CritterPower',
			objectId: (text(o, 'linkedobject') ?? '').trim().toLowerCase(),
			force: int(o, 'force', 1),
			netHits: int(o, 'nethits'),
			self: bool(o, 'self', true)
		}));
	return {
		contacts,
		lifestyles,
		expenses,
		calendar,
		customImprovements,
		limitModifiers,
		sustained
	};
}

/** The whole character document, before linking to a ruleset. */
export function mapCharacter(ch: Node, outer: MapContext): Input {
	const ctx: MapContext = { ...outer, clips: [] };
	const out = mapCharacterFields(ch, ctx);
	const lists = [
		(out.gear ?? []) as GearInput[],
		...((out.vehicles ?? []) as { gear?: GearInput[] }[]).map((v) => v.gear ?? [])
	];
	resolveClips(lists, ctx.clips!);
	resolveLocations(ch, out);
	return out;
}

/**
 * Port of the location lookup in Gear.cs, Armor.cs, Weapon.cs and Vehicle.cs: Load. Newer files
 * save an item's location as the id of a location in <gearlocations> and the like; older files
 * save its name.
 */
function resolveLocations(ch: Node, out: Input) {
	const names = new Map<string, string>();
	for (const section of ['gearlocations', 'armorlocations', 'weaponlocations', 'vehiclelocations'])
		for (const l of list(ch, section, 'location')) {
			const id = text(l, 'guid')?.trim().toLowerCase();
			const name = text(l, 'name');
			if (id && name) names.set(id, name);
		}
	if (!names.size) return;
	const fix = (it: { location?: string }) => {
		const name = it.location && names.get(it.location.toLowerCase());
		if (name) it.location = name;
	};
	const gear = (list: GearInput[] | undefined) => {
		for (const g of list ?? []) {
			fix(g);
			gear(g.children);
		}
	};
	const weapons = (list: WeaponInput[] | undefined) => {
		for (const w of list ?? []) {
			fix(w);
			weapons(w.underbarrel);
		}
	};
	gear(out.gear as GearInput[]);
	weapons(out.weapons as WeaponInput[]);
	for (const a of out.armor ?? []) fix(a);
	for (const v of out.vehicles ?? []) {
		fix(v);
		gear(v.gear as GearInput[]);
		weapons(v.weapons as WeaponInput[]);
	}
}

function mapCharacterFields(ch: Node, ctx: MapContext): Input {
	const sources = list(ch, 'sources', 'source')
		.map((s) => s.t ?? '')
		.filter(Boolean);
	const customData = list(ch, 'customdatadirectorynames', 'directoryname')
		.map((s) => s.t ?? '')
		.filter(Boolean);
	return {
		schemaVersion: CHARACTER_SCHEMA_VERSION,
		settings: text(ch, 'settings') || 'default.xml',
		buildMethod: buildMethod(ch, ctx),
		created: bool(ch, 'created'),
		essenceAtSpecialStart: essenceAtSpecialStart(ch),
		identity: identity(ch),
		metatype: metatype(ch),
		priorities: priorities(ch),
		sumToTen: int(ch, 'sumtoten', 10),
		buildKarma: int(ch, 'buildkarma', 25),
		nuyenBP: int(ch, 'nuyenbp'),
		magSplitAdept: int(ch, 'magsplitadept'),
		attributes: attributes(ch),
		magEnabled: bool(ch, 'magenabled'),
		resEnabled: bool(ch, 'resenabled'),
		depEnabled: bool(ch, 'depenabled'),
		adept: bool(ch, 'adept'),
		magician: bool(ch, 'magician'),
		technomancer: bool(ch, 'technomancer'),
		ai: bool(ch, 'ai'),
		critter: bool(ch, 'critter'),
		...skills(ch, ctx),
		qualities: qualities(ch, ctx),
		...magic(ch, ctx),
		...equipment(ch, ctx),
		...life(ch, ctx),
		condition: { physical: int(ch, 'physicalcmfilled'), stun: int(ch, 'stuncmfilled') },
		streetCred: int(ch, 'streetcred'),
		notoriety: int(ch, 'notoriety'),
		publicAwareness: int(ch, 'publicawareness'),
		burntStreetCred: int(ch, 'burntstreetcred'),
		sources: [...sources, ...customData.map((d) => `custom:${d}`)]
	};
}

/**
 * Port of Chummer/Backend/Uniques/Tradition.cs: LegacyLoad, for files saved before traditions had
 * their own node: <tradition> holds just the name ("Custom" takes <traditionname> and the
 * character's spirit nodes), <stream> the technomancer's stream, and attribute names in the drain
 * are wrapped in braces.
 */
function legacyTradition(ch: Node) {
	const t = child(ch, 'tradition');
	const sweep = (d: string | undefined) =>
		d
			?.replace(/\b(BOD|AGI|REA|STR|CHA|INT|LOG|WIL|EDG|MAG|RES|DEP|ESS)\b/g, '{$1}')
			.replace('{MAG}Adept', '{MAGAdept}');
	const own = t && !t.c?.length ? (t.t ?? '').trim() : '';
	if (own) {
		const custom = own === 'Custom';
		return {
			sourceId: '',
			name: custom ? (text(ch, 'traditionname') ?? own) : own,
			drain: sweep(opt(ch, 'traditiondrain')),
			spirits: custom
				? {
						combat: opt(ch, 'spiritcombat'),
						detection: opt(ch, 'spiritdetection'),
						health: opt(ch, 'spirithealth'),
						illusion: opt(ch, 'spiritillusion'),
						manipulation: opt(ch, 'spiritmanipulation')
					}
				: {},
			stream: false
		};
	}
	const stream = opt(ch, 'stream');
	if (stream && (!t || !t.c?.length))
		return {
			sourceId: '',
			name: stream,
			drain: sweep(opt(ch, 'streamfading')),
			spirits: {},
			stream: true
		};
	return undefined;
}
