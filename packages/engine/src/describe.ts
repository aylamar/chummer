// SPDX-License-Identifier: GPL-3.0-or-later
// What an item does, in plain English, from the bonus tags in its data record.
//
// Chummer has no such text: it only applies the bonuses. The meaning of each tag comes from its
// handler in Chummer/Backend/Improvements/AddImprovementCollection.cs and from the notes in
// improvements.xml. Tags this file does not know are left out, never guessed at.
import type { XmlNodeJson } from '@chummer/data';
import { evaluate, processFixedValues } from '@chummer/expr';
import { childOf, childrenOf, innerText, textIn } from './bonus.ts';
import { LIMIT_CONDITIONS } from './limit-conditions.ts';

export interface DescribeOptions {
	/** The item's rating. Without one, values that depend on it list every rating: "+1/2/3". */
	rating?: number;
	/** The highest rating the record allows, to list the values when `rating` is not known. */
	maxRating?: number;
	/** The choice stored on the item, which answers its "of your choice" bonuses. */
	extra?: string;
	/** Name of a record given by id, e.g. of the quality another one turns off. */
	nameOf?: (file: string, id: string) => string | undefined;
}

export const ATTRIBUTE_TITLES: Record<string, string> = {
	BOD: 'Body',
	AGI: 'Agility',
	REA: 'Reaction',
	STR: 'Strength',
	CHA: 'Charisma',
	INT: 'Intuition',
	LOG: 'Logic',
	WIL: 'Willpower',
	EDG: 'Edge',
	MAG: 'Magic',
	MAGAdept: 'Magic (adept)',
	RES: 'Resonance',
	DEP: 'Depth',
	ESS: 'Essence',
	INI: 'Initiative'
};
export const attributeName = (a: string) => ATTRIBUTE_TITLES[a] ?? a;

/** "a, b or c" */
function orList(items: string[]): string {
	if (items.length < 2) return items[0] ?? '';
	return `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`;
}
const splitList = (s: string | undefined) =>
	(s ?? '')
		.split(',')
		.map((x) => x.trim())
		.filter(Boolean);
const isTrue = (s: string | undefined) => s?.toLowerCase() === 'true';

/** A condition as it is written in the data, as words; '' when it adds nothing for a reader. */
export function conditionText(condition: string | undefined): string {
	const c = condition?.trim() ?? '';
	if (!c) return '';
	if (c.startsWith('LimitCondition_')) {
		const key = c.slice('LimitCondition_'.length);
		// Custom data can bring keys of its own: split them into words.
		return LIMIT_CONDITIONS[key] ?? key.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
	}
	if (/^\/character\/created\s*=\s*false/i.test(c) || c === 'create') return 'at creation';
	if (c === '/character/created' || c === 'career') return 'in career mode';
	if (c === 'not(/spell/alchemical)') return 'not alchemical preparations';
	// Any other XPath is for Chummer, not for people.
	return c.includes('/') && /[/[(]\w*\//.test(c) ? '' : c;
}
const when = (condition: string | undefined) => {
	const c = conditionText(condition);
	return c ? ` (${c})` : '';
};

/** A value that may depend on the rating. */
interface Amount {
	/** With a sign: "+2", "-1", "+1/2/3". */
	signed: string;
	/** Without a plus sign: "2", "-1", "1/2/3". */
	plain: string;
	/** Exactly 1 or -1, for "die" and "dice". */
	one: boolean;
	zero: boolean;
}

const LISTED_RATINGS = 6;
const format = (n: number) => String(Math.round(n * 100) / 100);

function evaluateAt(expr: string, rating: number): number | undefined {
	try {
		const n = evaluate(processFixedValues(expr, rating), { Rating: rating });
		return Number.isFinite(n) ? n : undefined;
	} catch {
		return undefined;
	}
}

/** An expression that needs the character, such as "{STR}+1", as text. */
const expressionText = (expr: string) =>
	expr
		.replace(/[{}]/g, '')
		.replace(/\bdiv\b/g, '/')
		.trim();

function amount(raw: string | undefined, o: DescribeOptions): Amount {
	const expr = raw?.trim() || '0';
	const byRating = /Rating|FixedValues/.test(expr);
	const ratings =
		!byRating || o.rating !== undefined
			? [o.rating ?? 1]
			: o.maxRating && o.maxRating <= LISTED_RATINGS
				? Array.from({ length: o.maxRating }, (_, i) => i + 1)
				: [];
	const values = ratings.map((r) => evaluateAt(expr, r));
	if (!values.length || values.some((v) => v === undefined)) {
		const text = expressionText(expr.replace(/\{(\w+)\}/g, (_, a: string) => attributeName(a)));
		const simple = /^[+-]?\w+$/.test(text);
		const plain = simple ? text.replace(/^\+/, '') : `(${text})`;
		return {
			plain,
			signed: /^-\w+$/.test(plain) ? plain : `+${plain}`,
			one: false,
			zero: false
		};
	}
	const all = values as number[];
	const list = all.every((v) => v === all[0]) ? [all[0]!] : all;
	const single = list.length === 1;
	// "+1/2/3" when every value has the same sign, else each value keeps its own.
	const sameSign = list.every((v) => v >= 0) || list.every((v) => v <= 0);
	const sign = list.some((v) => v < 0) ? '-' : '+';
	const signed = sameSign
		? sign + list.map((v) => format(Math.abs(v))).join('/')
		: list.map((v) => (v < 0 ? format(v) : `+${format(v)}`)).join('/');
	return {
		signed,
		plain: signed.replace(/^\+/, ''),
		one: single && Math.abs(all[0]!) === 1,
		zero: list.every((v) => v === 0)
	};
}

/**
 * A line of text. Lines with the same `text` that differ only in `item` are joined, so a quality
 * that adds a die to four skills takes one line: `text` holds "%" where the items go.
 */
type Line = string | { text: string; item: string };

/** What a describer works with. */
class Describer {
	constructor(readonly o: DescribeOptions) {}
	amount(expr: string | undefined): Amount {
		return amount(expr, this.o);
	}
	/** "+2 dice to resist damage" */
	dice(expr: string | undefined, rest: string): string[] {
		const a = this.amount(expr);
		return a.zero ? [] : [`${a.signed} ${a.one ? 'die' : 'dice'} ${rest}`];
	}
	/** "+2 Armor" */
	plus(expr: string | undefined, what: string): string[] {
		const a = this.amount(expr);
		return a.zero ? [] : [`${a.signed} ${a.one ? what.replace('boxes', 'box') : what}`];
	}
	/** The stored choice, or `fallback` when nothing is chosen yet. */
	choice(fallback: string): string {
		return this.o.extra?.trim() || fallback;
	}
	name(file: string, id: string): string {
		return this.o.nameOf?.(file, id) ?? id;
	}
	/** The attribute the player picks from the allowed ones. */
	attributeChoice(node: XmlNodeJson): string {
		if (this.o.extra)
			return this.o.extra
				.split(',')
				.map((a) => attributeName(a.trim()))
				.join(', ');
		const allowed = childrenOf(node, 'attribute').map((a) => attributeName(innerText(a)));
		return allowed.length ? `${orList(allowed)} (your choice)` : 'an attribute of your choice';
	}
	/** The skill the player picks, from a selectskill-like node. */
	skillChoice(node: XmlNodeJson): string {
		if (this.o.extra) return this.o.extra;
		const a = node.a ?? {};
		const named = splitList(a.limittoskill);
		if (named.length) return `${orList(named)} (your choice)`;
		if (a.skillcategory) return `one ${orList(splitList(a.skillcategory))} skill of your choice`;
		if (a.skillgroup) return `one skill of the ${orList(splitList(a.skillgroup))} group`;
		if (a.limittoattribute)
			return `one skill linked to ${orList(splitList(a.limittoattribute).map(attributeName))}`;
		return isTrue(a.knowledgeskills)
			? 'one knowledge skill of your choice'
			: 'one skill of your choice';
	}
}

type DescribeTag = (node: XmlNodeJson, d: Describer) => Line[];
const TAGS = new Map<string, DescribeTag>();
const tag = (names: string | string[], fn: DescribeTag) => {
	for (const n of [names].flat()) TAGS.set(n, fn);
};

// Tags with one value and a fixed meaning.

/** Dice pools: "+2 dice" and the text. */
const DICE: Record<string, string> = {
	damageresistance: 'to resist damage',
	surprise: 'on Surprise tests',
	dodge: 'on defense tests',
	defensetest: 'on defense tests',
	spellresistance: 'to resist spells',
	mentalmanipulationresist: 'to resist mental manipulation spells',
	physicalmanipulationresist: 'to resist physical manipulation spells',
	manaillusionresist: 'to resist mana illusions',
	physicalillusionresist: 'to resist physical illusions',
	detectionspellresist: 'to resist detection spells',
	directmanaspellresist: 'to resist direct mana spells',
	directphysicalspellresist: 'to resist direct physical spells',
	drainresist: 'to resist Drain',
	fadingresist: 'to resist Fading',
	fatigueresist: 'to resist fatigue',
	radiationresist: 'to resist radiation',
	sonicresist: 'to resist sonic attacks',
	judgeintentions: 'to judge intentions, and against others judging yours',
	judgeintentionsoffense: "to judge others' intentions",
	judgeintentionsdefense: 'against others judging your intentions',
	composure: 'on Composure tests',
	memory: 'on Memory tests',
	liftandcarry: 'to lift and carry',
	stuncmrecovery: 'to recover from Stun damage',
	physicalcmrecovery: 'to recover from Physical damage'
};
for (const [name, rest] of Object.entries(DICE)) tag(name, (n, d) => d.dice(innerText(n), rest));
for (const a of ['BOD', 'AGI', 'REA', 'STR', 'CHA', 'INT', 'LOG', 'WIL'])
	tag(`decrease${a.toLowerCase()}resist`, (n, d) =>
		d
			.dice(innerText(n), 'to resist spells that decrease %')
			.map((text) => ({ text, item: ATTRIBUTE_TITLES[a]! }))
	);

/** Plain modifiers: "+2" and the text. */
const PLUS: Record<string, string> = {
	armor: 'Armor',
	firearmor: 'Armor against fire',
	coldarmor: 'Armor against cold',
	electricityarmor: 'Armor against electricity',
	acidarmor: 'Armor against acid',
	fallingarmor: 'Armor against falling',
	physicallimit: 'Physical limit',
	mentallimit: 'Mental limit',
	sociallimit: 'Social limit',
	initiative: 'Initiative',
	matrixinitiative: 'Matrix Initiative',
	unarmeddv: 'damage on unarmed attacks',
	unarmedap: 'AP on unarmed attacks',
	unarmedreach: 'Reach on unarmed attacks',
	throwstr: 'Strength for thrown weapon damage',
	throwrange: 'Strength for thrown weapon range',
	throwrangestr: 'Strength for thrown weapon range',
	concealability: 'Concealability of your weapons',
	notoriety: 'Notoriety',
	streetcred: 'Street Cred',
	publicawareness: 'Public Awareness',
	astralreputation: 'Astral Reputation',
	essencemax: 'maximum Essence',
	essencepenalty: 'Essence',
	adeptpowerpoints: 'adept power points',
	freespiritpowerpoints: 'free spirit power points',
	complexformlimit: 'to the number of complex forms you may know',
	spelllimit: 'to the number of spells you may know',
	nativelanguagelimit: 'to the number of native languages',
	contactkarma: 'Karma cost for each contact',
	contactkarmaminimum: 'to the least Karma a contact costs',
	nuyenmaxbp: 'to the most Karma you may turn into nuyen at creation',
	armorencumbrancepenalty: 'to the armor encumbrance penalty',
	streetcredmultiplier: 'to the Karma needed for each point of Street Cred',
	availability: 'Availability of the gear you buy',
	specialmodificationlimit: 'special modification slots',
	devicerating: 'Device Rating',
	drugpositiveattributemodifier: 'to every attribute bonus from drugs'
};
for (const [name, what] of Object.entries(PLUS))
	tag(name, (n, d) => d.plus(innerText(n), what).map((t) => t + when(n.a?.condition)));

/** Multipliers in percent of the usual value. */
const PERCENT: Record<string, string> = {
	genetechcostmultiplier: 'Genetech costs % of its usual price',
	genetechessmultiplier: 'Genetech costs % of its usual Essence',
	basicbiowareessmultiplier: 'Basic bioware costs % of its usual Essence',
	biowareessmultiplier: 'Bioware costs % of its usual Essence',
	biowaretotalessmultiplier: 'All bioware costs % of its usual Essence',
	cyberwareessmultiplier: 'Cyberware costs % of its usual Essence',
	cyberwaretotalessmultiplier: 'All cyberware costs % of its usual Essence',
	specialattburnmultiplier: 'Essence loss takes % of the usual Magic or Resonance',
	specialatttotalburnmultiplier: 'Essence loss takes % of the usual Magic or Resonance'
};
for (const [name, text] of Object.entries(PERCENT)) {
	const describe: DescribeTag = (n, d) => [text.replace('%', `${d.amount(innerText(n)).plain}%`)];
	tag([name, `${name}nonretroactive`], describe);
}

/** Switches: the tag alone says it all. */
const FLAGS: Record<string, string> = {
	unarmeddvphysical: 'Unarmed attacks do Physical damage',
	ambidextrous: 'No penalty for using your off hand',
	softweave: 'Softweave: armor weighs you down less',
	addesstostuncmrecovery: 'Adds your Essence to dice to recover from Stun damage',
	addesstophysicalcmrecovery: 'Adds your Essence to dice to recover from Physical damage',
	ignorecmpenaltystun: 'Ignore wound penalties from Stun damage',
	ignorecmpenaltyphysical: 'Ignore wound penalties from Physical damage',
	reflexrecorderoptimization:
		'With a reflex recorder: no penalty to default on other skills of the recorded skill group',
	friendsinhighplaces: 'Contacts may have a Connection above 6 at creation',
	erased: 'Public Awareness never goes above 1',
	overclocker: 'Raise one attribute of your cyberdeck by 1',
	quickeningmetamagic: 'Gives the Quickening metamagic',
	magicianswaydiscount: 'Adept powers can take the adept way discount',
	allowspritefettering: 'You can fetter sprites',
	enablecyberzombie: 'Allows conversion into a cyberzombie',
	adapsin: 'Cyberware grades cost less Essence (Adapsin)',
	disablebioware: 'You cannot have bioware',
	disablecyberware: 'You cannot have cyberware',
	selecttradition: 'Pick a magical tradition',
	selectmentorspirit: 'Pick a mentor spirit',
	selectparagon: 'Pick a paragon',
	addweapon: 'Comes with a weapon',
	allowskilldefaulting: 'You can default on skills that do not allow it'
};
for (const [name, text] of Object.entries(FLAGS)) tag(name, () => [text]);

// Toxins, pathogens and addiction: one tag for each way in.
for (const [prefix, what] of [
	['toxin', 'toxins'],
	['pathogen', 'diseases']
] as const)
	for (const way of ['contact', 'ingestion', 'inhalation', 'injection']) {
		tag(`${prefix}${way}resist`, (n, d) =>
			d.dice(innerText(n), `to resist ${what} (%)`).map((text) => ({ text, item: way }))
		);
		tag(`${prefix}${way}immune`, () => [{ text: `Immune to ${what} (%)`, item: way }]);
	}
for (const kind of ['physiological', 'psychological'])
	for (const [suffix, stage] of [
		['firsttime', 'to resist getting addicted (%)'],
		['alreadyaddicted', 'to resist an existing addiction (%)']
	] as const)
		tag(`${kind}addiction${suffix}`, (n, d) =>
			d.dice(innerText(n), stage).map((text) => ({ text, item: kind }))
		);
/** Joined items that cover every case, so the brackets say nothing. */
const COMPLETE = [
	' (contact, ingestion, inhalation, injection)',
	' (physiological, psychological)'
];

// Attributes and limits.

const attributeLines = (n: XmlNodeJson, name: string, d: Describer): string[] => {
	const max = textIn(n, 'max');
	return [
		...d.plus(textIn(n, 'val') ?? textIn(n, 'value'), name),
		...d.plus(textIn(n, 'min'), `minimum ${name}`),
		...(max?.endsWith('-natural')
			? [`Natural maximum ${name} becomes ${max.replace(/-natural$/, '')}`]
			: d.plus(max, `maximum ${name}`)),
		...d.plus(textIn(n, 'aug'), `augmented maximum ${name}`)
	].map((t) => t + when(textIn(n, 'condition')));
};
tag(['specificattribute', 'attribute'], (n, d) =>
	attributeLines(n, attributeName(textIn(n, 'name') ?? ''), d)
);
tag('selectattribute', (n, d) => attributeLines(n, d.attributeChoice(n), d));
tag('selectattributes', (n, d) => {
	const picks = childrenOf(n, 'selectattribute');
	const chosen = splitList(d.o.extra);
	return picks.flatMap((p, i) =>
		attributeLines(
			p,
			chosen.length === picks.length
				? attributeName(chosen[i]!)
				: new Describer({ ...d.o, extra: undefined }).attributeChoice(p),
			d
		)
	);
});
tag('attributelevel', (n, d) => {
	const options = (childOf(n, 'options')?.c ?? []).map((o) => attributeName(innerText(o)));
	const name = textIn(n, 'name');
	return d.plus(textIn(n, 'val') ?? '1', '%').map((text) => ({
		text,
		item: name
			? attributeName(name)
			: `${options.length ? orList(options) : 'an attribute'} (your choice)`
	}));
});
tag('replaceattributes', (n) =>
	childrenOf(n, 'replaceattribute').map((r) => ({
		text: 'Attribute limits become %',
		item: `${attributeName(textIn(r, 'name') ?? '')} ${textIn(r, 'min') ?? '0'} to ${textIn(r, 'max') ?? '0'}`
	}))
);
tag('attributemaxclamp', (n) => [
	{ text: '% cannot go above its natural maximum', item: attributeName(innerText(n)) }
]);
tag('enableattribute', (n) => [`You have a ${attributeName(textIn(n, 'name') ?? '')} attribute`]);
tag('enabletab', (n) =>
	childrenOf(n, 'name').flatMap((t) => {
		const text = {
			magician: 'You can cast spells and summon spirits',
			adept: 'You can use adept powers',
			technomancer: 'You can thread complex forms and compile sprites',
			'advanced programs': 'You can use advanced programs'
		}[innerText(t).toLowerCase()];
		return text ? [text] : [];
	})
);
tag('cyberseeker', (n) => [
	innerText(n) === 'BOX'
		? '-3 Physical condition monitor boxes for every 2 cyberlimbs (up to -6)'
		: { text: '+1 % for every 2 cyberlimbs (up to +2)', item: attributeName(innerText(n)) }
]);
tag('essencepenaltyt100', (n, d) => d.plus(`(${innerText(n)}) div 100`, 'Essence'));
for (const [name, what] of [
	['essencepenaltymagonlyt100', 'Magic'],
	['essencepenaltyresonlyt100', 'Resonance'],
	['essencepenaltydeponlyt100', 'Depth']
] as const)
	tag(name, (n, d) => d.plus(`(${innerText(n)}) div 100`, `Essence when working out ${what} loss`));
tag('limitmodifier', (n, d) =>
	d
		.plus(textIn(n, 'value'), `% limit${when(textIn(n, 'condition'))}`)
		.map((text) => ({ text, item: textIn(n, 'limit') ?? '' }))
);
tag('limit', (n, d) =>
	d.plus(textIn(n, 'value'), '% limit').map((text) => ({ text, item: textIn(n, 'name') ?? '' }))
);
tag('selectlimit', (n, d) => d.plus(textIn(n, 'val'), `${d.choice('one')} limit`));

// Damage, initiative and movement.

tag('conditionmonitor', (n, d) => [
	...d.plus(textIn(n, 'physical'), 'Physical condition monitor boxes'),
	...d.plus(textIn(n, 'stun'), 'Stun condition monitor boxes'),
	...d.plus(textIn(n, 'overflow'), 'Physical overflow boxes'),
	...d.plus(textIn(n, 'threshold'), 'boxes between wound penalties'),
	...['thresholdoffset', 'sharedthresholdoffset'].flatMap((k) => {
		const a = d.amount(textIn(n, k));
		const boxes = `${a.plain.replace(/^-/, '')} ${a.one ? 'box' : 'boxes'}`;
		if (a.zero) return [];
		return a.signed.startsWith('-')
			? [`Wound penalties start ${boxes} of damage earlier`]
			: [`Ignore ${boxes} of damage before wound penalties start`];
	})
]);
for (const [prefix, what] of [
	['', 'Initiative'],
	['matrix', 'Matrix Initiative']
] as const)
	tag(
		['dice', 'pass', 'diceadd'].map((s) => `${prefix}initiative${s}`),
		(n, d) => {
			const a = d.amount(innerText(n));
			return a.zero ? [] : [`${a.signed} ${what} ${a.one ? 'Die' : 'Dice'}`];
		}
	);
const MOVES: Record<string, string> = { Ground: 'on the ground', Swim: 'swimming', Fly: 'flying' };
const move = (n: XmlNodeJson) => MOVES[textIn(n, 'category') ?? ''] ?? 'by any means';
for (const [name, plain, percent] of [
	['walkmultiplier', 'walking speed multiplier', 'walking speed'],
	['runmultiplier', 'running speed multiplier', 'running speed'],
	['sprintbonus', '% of a meter for each sprinting hit', 'sprinting distance']
] as const)
	tag(name, (n, d) => {
		const val = textIn(n, 'val');
		const pct = textIn(n, 'percent');
		// CHUMMER: sprint bonuses are in hundredths of a meter.
		const byValue =
			name === 'sprintbonus'
				? d.plus(val && `(${val}) div 100`, `m for each sprinting hit, ${move(n)}`)
				: d.plus(val, `${plain}, ${move(n)}`);
		const p = d.amount(pct);
		return [...byValue, ...(p.zero ? [] : [`${p.signed}% ${percent}, ${move(n)}`])];
	});
tag('movementreplace', (n, d) => {
	const speed = textIn(n, 'speed')?.toLowerCase() ?? 'walk';
	const val = textIn(n, 'val');
	if (speed === 'sprint')
		return [`Sprinting ${move(n)}: ${d.amount(val && `(${val}) div 100`).plain} m for each hit`];
	return [
		`${speed === 'run' ? 'Running' : 'Walking'} speed ${move(n)}: Agility x ${d.amount(val).plain}`
	];
});
tag('addlimb', (n, d) => d.plus(textIn(n, 'val'), `extra limbs (${textIn(n, 'limbslot') ?? ''})`));

// Skills.

const skillBonus = (
	n: XmlNodeJson,
	d: Describer,
	expr: string | undefined,
	item: string
): Line[] => {
	const ranks = isTrue(textIn(n, 'applytorating'));
	const a = d.amount(expr);
	if (a.zero) return [];
	const unit = ranks ? 'to the rating of' : a.one ? 'die on' : 'dice on';
	return [{ text: `${a.signed} ${unit} %${when(textIn(n, 'condition'))}`, item }];
};
tag('specificskill', (n, d) => {
	const name = textIn(n, 'name') ?? '';
	return [
		...skillBonus(n, d, textIn(n, 'bonus'), name),
		...d.plus(textIn(n, 'max'), 'to the maximum rating of %').map((text) => ({ text, item: name })),
		...(childOf(n, 'disablespecializationeffects')
			? [{ text: 'Specializations of % give no bonus', item: name }]
			: [])
	];
});
tag('selectskill', (n, d) => {
	const skill = d.skillChoice(n);
	return [
		...skillBonus(n, d, textIn(n, 'val'), skill),
		...d.plus(textIn(n, 'max'), `to the maximum rating of ${skill}`),
		...(isTrue(textIn(n, 'disablespecializationeffects'))
			? [`Specializations of ${skill} give no bonus`]
			: [])
	];
});
for (const [name, what] of [
	['skillcategory', (s: string) => `${s} skills`],
	['skillgroup', (s: string) => `${s} group skills`],
	['skillattribute', (s: string) => `skills using ${attributeName(s)}`],
	['skilllinkedattribute', (s: string) => `skills linked to ${attributeName(s)}`]
] as const)
	tag(name, (n, d) => {
		const target = textIn(n, 'name') ?? '';
		const exclude = textIn(n, 'exclude');
		return skillBonus(
			n,
			d,
			textIn(n, 'bonus'),
			what(target) + (exclude ? ` except ${exclude}` : '')
		);
	});
const ranks = (d: Describer, val: string | undefined, item: string): Line[] => {
	const a = d.amount(val ?? '1');
	return a.zero ? [] : [{ text: `${a.signed} ${a.one ? 'rank' : 'ranks'} in %`, item }];
};
tag('skilllevel', (n, d) => {
	const select = childOf(n, 'selectskill');
	return ranks(
		d,
		textIn(n, 'val'),
		textIn(n, 'name') ?? (select ? d.skillChoice(select) : 'a skill')
	);
});
tag('skillgrouplevel', (n, d) =>
	ranks(d, textIn(n, 'val'), `the ${textIn(n, 'name') ?? d.choice('chosen')} skill group`)
);
tag('knowledgeskilllevel', (n, d) => {
	const name = textIn(n, 'name');
	const group = textIn(n, 'group');
	return ranks(
		d,
		textIn(n, 'val'),
		name && name !== '[Any]'
			? name
			: group
				? `${/^[AEIOU]/.test(group) ? 'an' : 'a'} ${group} knowledge skill`
				: 'a knowledge skill'
	);
});
tag('knowledgeskillpoints', (n, d) => d.plus(innerText(n), 'free knowledge skill points'));
tag('addskillspecialization', (n) => [
	`Free specialization: ${textIn(n, 'skill') ?? ''} (${textIn(n, 'spec') ?? ''})`
]);
tag('addskillspecializationoption', (n) => {
	const list = childrenOf(childOf(n, 'skills') ?? { n: 'skills' }, 'skill').map(innerText);
	const skills = list.length ? list : [textIn(n, 'skill') ?? ''];
	return [`You can specialize ${orList(skills)} in ${textIn(n, 'spec') ?? ''}`];
});
tag('selectexpertise', (n, d) => [`Expertise in ${d.choice(d.skillChoice(n))}`]);
tag('unlockskills', (n) => {
	const only = n.a?.name;
	return [`You can learn ${only ? only : `${orList(splitList(innerText(n)))} skills`}`];
});
tag(['skilldisable'], (n) => [{ text: 'You cannot use %', item: innerText(n) }]);
tag('skillgroupdisable', (n) => [{ text: 'You cannot use the skill group %', item: innerText(n) }]);
tag('skillgroupdisablechoice', (_n, d) => [`You cannot use the ${d.choice('chosen')} skill group`]);
tag('skillgroupcategorydisable', (n) => [
	{ text: 'You cannot buy skill groups that hold % skills', item: innerText(n) }
]);
tag('blockskillcategorydefaulting', (n) => [
	{ text: 'You cannot default on % skills', item: innerText(n) }
]);
tag('skillenablemovement', (n) => [
	{ text: 'You can use % without that kind of movement', item: innerText(n) }
]);
tag('skillwire', (n, d) => [`Runs skillsofts up to rating ${d.amount(innerText(n)).plain}`]);
tag('hardwires', (n, d) => [
	`${d.skillChoice(n)} at rating ${d.amount(innerText(n)).plain}, in place of your own rating`
]);
tag('activesoft', (n, d) => [
	`${d.skillChoice(n)} at rating ${d.amount(textIn(n, 'val')).plain}, through skillwires`
]);
tag('skillsoft', (n, d) => [
	`${d.choice('one knowledge skill or language')} at rating ${d.amount(textIn(n, 'val')).plain}, through a skilljack`
]);
tag('skillsoftaccess', (n, d) => [
	`Runs knowsofts and linguasofts up to rating ${d.amount(innerText(n)).plain}`
]);
tag('swapskillattribute', (n) => [
	`${textIn(n, 'limittoskill') ?? 'The skill'} uses ${attributeName(textIn(n, 'attribute') ?? '')}`
]);
tag('swapskillspecattribute', (n) => [
	`${textIn(n, 'limittoskill') ?? 'The skill'} (${textIn(n, 'spec') ?? ''}) uses ${attributeName(textIn(n, 'attribute') ?? '')}`
]);
tag('actiondicepool', (n, d) =>
	// Codeslinger has no value in the data; it gives 2 dice (see matrix-actions.ts).
	d.dice(textIn(n, 'val') ?? '2', `on the ${textIn(n, 'name') ?? d.choice('chosen')} action`)
);

// Weapons.

tag('reach', (n, d) => d.plus(innerText(n), n.a?.name ? `Reach with ${n.a.name}` : 'Reach'));
tag('smartlink', (n, d) => [
	`Smartlink: +${d.amount(innerText(n)).plain} on attacks with smartgun weapons`
]);
tag('weaponspecificdice', (n, d) => d.dice(innerText(n), `with ${d.choice('the chosen weapon')}`));
tag('weaponaccuracy', (n, d) =>
	d.plus(
		textIn(n, 'value'),
		`Accuracy with ${(textIn(n, 'name') ?? '').replace(/^\[contains\]/, 'weapons named ')}`
	)
);
tag('weaponskillaccuracy', (n, d) => {
	const select = childOf(n, 'selectskill');
	return d.plus(
		textIn(n, 'value'),
		`Accuracy with weapons using ${textIn(n, 'name') ?? (select ? d.skillChoice(select) : d.choice('the chosen skill'))}`
	);
});
for (const [name, what] of [
	['weaponcategorydice', 'dice'],
	['weaponcategorydv', 'damage'],
	['weaponcategoryap', 'AP'],
	['weaponcategoryaccuracy', 'Accuracy'],
	['weaponcategoryreach', 'Reach']
] as const)
	tag(name, (n, d) => {
		const select = childOf(n, 'selectskill');
		const categories = childrenOf(childOf(n, 'selectcategory') ?? { n: '' }, 'category');
		const target =
			textIn(n, 'name') ??
			d.choice(
				select
					? d.skillChoice(select)
					: `${orList(categories.map(innerText)) || 'a weapon category'} (your choice)`
			);
		const value = textIn(n, 'bonus') ?? textIn(n, 'value');
		return what === 'dice'
			? d.dice(value, `with ${target}`)
			: d.plus(value, `${what} with ${target}`);
	});
tag('naturalweapon', (n, d) => [
	[
		`Natural weapon: ${textIn(n, 'name') ?? ''}`,
		`damage ${expressionText(textIn(n, 'damage') ?? '')}`,
		`AP ${textIn(n, 'ap') || '-'}`,
		...d.plus(textIn(n, 'reach'), 'Reach')
	].join(', ')
]);

// Magic and the Matrix.

tag(['spellcategory', 'spellcategorydicepool'], (n, d) =>
	d
		.dice(textIn(n, 'val'), `on % spells${when(textIn(n, 'condition'))}`)
		.map((text) => ({ text, item: textIn(n, 'name') ?? '' }))
);
tag('spelldicepool', (n, d) =>
	d.dice(textIn(n, 'val'), 'to cast %').map((text) => ({
		text,
		item: textIn(n, 'name') ?? d.name('spells.xml', textIn(n, 'id') ?? '')
	}))
);
const descriptor = (n: XmlNodeJson) =>
	(textIn(n, 'descriptor') ?? '').replace(/,?\s*NOT\((\w+)\)/g, ', not $1');
tag('spellcategorydrain', (n, d) =>
	d.plus(
		textIn(n, 'val'),
		`Drain for ${textIn(n, 'category') ?? d.choice('the chosen category of')} spells`
	)
);
tag('spellcategorydamage', (n, d) =>
	d.plus(textIn(n, 'val'), `damage with ${textIn(n, 'category') ?? ''} spells`)
);
tag('spelldescriptordamage', (n, d) =>
	d.plus(textIn(n, 'val'), `damage with spells that are ${descriptor(n)}`)
);
tag('spelldescriptordrain', (n, d) =>
	d.plus(textIn(n, 'val'), `Drain for spells that are ${descriptor(n)}`)
);
for (const [name, what] of [
	['drainvalue', 'Drain'],
	['fadingvalue', 'Fading']
] as const)
	tag(name, (n, d) =>
		n.a?.specific
			? d.plus(innerText(n), `${what} for %`).map((text) => ({ text, item: n.a!.specific! }))
			: d.plus(innerText(n), what)
	);
tag('limitspellcategory', (n, d) => [
	{ text: 'You can only cast % spells', item: innerText(n) || d.choice('one category of') }
]);
tag('allowspellcategory', (n) => [{ text: 'You can always learn %', item: innerText(n) }]);
tag('blockspelldescriptor', (n) => [
	{ text: 'You cannot learn spells with the descriptor %', item: innerText(n) }
]);
tag('allowspellrange', (n) => [
	{ text: 'You can learn spells with range %', item: SPELL_RANGES[innerText(n)] ?? innerText(n) }
]);
tag('freespells', (n, d) => {
	const from = n.a?.skill ?? (n.a?.attribute && attributeName(n.a.attribute));
	const touch = n.a?.limit?.includes('touchonly') ? 'touch ' : '';
	if (!from) return d.plus(innerText(n), 'free spells');
	return [`Free ${touch}spells: ${n.a?.limit?.includes('half') ? 'half your' : 'your'} ${from}`];
});
tag('addspell', (n) => [{ text: 'Gives the spell %', item: innerText(n) }]);
tag('selectspell', (_n, d) => [`Applies to ${d.choice('one spell of your choice')}`]);
tag('newspellkarmacost', (n, d) =>
	d.plus(innerText(n), `Karma to learn ${(n.a?.type ?? 'spells').toLowerCase()}`)
);
tag('newspellkarmacostmultiplier', (n, d) => [
	`Learning ${(n.a?.type ?? 'spells').toLowerCase()} costs ${d.amount(innerText(n)).plain}% of the usual Karma`
]);
tag('penaltyfreesustain', (n, d) => [
	`Sustain ${d.amount(textIn(n, 'count') ?? '1').plain} spells with no penalty${textIn(n, 'force') ? `, up to Force ${d.amount(textIn(n, 'force')).plain}` : ''}`
]);
tag('addmetamagic', (n) => [{ text: 'Gives the metamagic %', item: innerText(n) }]);
tag('addecho', (n) => [{ text: 'Gives the echo %', item: innerText(n) }]);
tag('metamagiclimit', (n) =>
	childrenOf(n, 'metamagic').map((m) => ({
		text: 'Metamagics you may take: %',
		item: innerText(m) + (m.a?.grade ? ` at grade ${m.a.grade}` : '')
	}))
);
const spirits = (n: XmlNodeJson, d: Describer) =>
	d.choice(orList(childrenOf(n, 'spirit').map(innerText)) || 'one spirit type of your choice');
tag('addspirit', (n, d) => [`You can also summon ${spirits(n, d)}`]);
tag('limitspiritcategory', (n, d) => [`The only spirits you can summon: ${spirits(n, d)}`]);
tag('selectsprite', (_n, d) => [
	`You can also compile ${d.choice('one sprite type of your choice')}`
]);
tag('specificpower', (n, d) => {
	const val = textIn(n, 'val');
	return [
		{
			text: 'Free adept power: %',
			item: `${textIn(n, 'name') ?? ''}${val ? ` ${d.amount(val).plain}` : ''}`
		}
	];
});
tag('selectpowers', (n, d) =>
	childrenOf(n, 'selectpower').map((p) => {
		const from = splitList(p.a?.limittopowers);
		const levels = d.amount(textIn(p, 'val') ?? '1').plain;
		return `Free adept power: ${d.choice(from.length ? `${orList(from)} (your choice)` : 'one of your choice')}, ${levels} ${textIn(p, 'pointsperlevel') ? `x ${textIn(p, 'pointsperlevel')} power points` : levels === '1' ? 'level' : 'levels'}`;
	})
);
tag('focusbindingkarmacost', (n, d) =>
	d.plus(textIn(n, 'val'), `Karma to bind a ${textIn(n, 'name') ?? 'focus'} (%)`).map((text) => ({
		text,
		item: textIn(n, 'extracontains') || 'any'
	}))
);
tag('focusbindingkarmamultiplier', (n, d) => [
	`Binding a ${textIn(n, 'name') ?? 'focus'} costs ${d.amount(textIn(n, 'val')).plain} x the usual Karma`
]);
const PERSONA: Record<string, string> = {
	devicerating: 'Device Rating',
	programlimit: 'program limit',
	attack: 'Attack',
	sleaze: 'Sleaze',
	dataprocessing: 'Data Processing',
	firewall: 'Firewall',
	matrixcm: 'Matrix condition monitor boxes'
};
tag('livingpersona', (n, d) =>
	(n.c ?? []).flatMap((c) =>
		PERSONA[c.n] ? d.plus(innerText(c), `Living Persona ${PERSONA[c.n]}`) : []
	)
);
tag('selectinherentaiprogram', (_n, d) => [`Inherent program: ${d.choice('one of your choice')}`]);

// Things an item gives, takes away or changes the price of.

tag('critterpowers', (n, d) =>
	childrenOf(n, 'power').map((p) => ({
		text: 'Critter powers: %',
		item: `${innerText(p).trim()}${p.a?.rating ? ` ${d.amount(p.a.rating).plain}` : ''}${p.a?.select ? ` (${p.a.select})` : ''}`
	}))
);
tag('optionalpowers', (n, d) => [
	`${d.o.extra ? 'Optional power' : 'Pick an optional power'}: ${d.choice(
		orList(
			childrenOf(n, 'optionalpower').map(
				(p) => innerText(p).trim() + (p.a?.select ? ` (${p.a.select})` : '')
			)
		)
	)}`
]);
tag('critterpowerlevels', (n, d) =>
	childrenOf(n, 'power').flatMap((p) => d.plus(textIn(p, 'val'), textIn(p, 'name') ?? ''))
);
tag('limitcritterpowercategory', (n) => [
	{ text: 'You can take critter powers from: %', item: innerText(n) }
]);
tag('addqualities', (n) =>
	childrenOf(n, 'addquality').map((q) => ({
		text: 'Gives the quality %',
		item: innerText(q) + (q.a?.rating && q.a.rating !== '1' ? ` ${q.a.rating}` : '')
	}))
);
tag('quality', (n) => [
	{
		text: 'Gives the quality %',
		item: innerText(n) + (n.a?.rating && n.a.rating !== '1' ? ` ${n.a.rating}` : '')
	}
]);
tag('selectquality', (n, d) => [
	`Gives a quality: ${d.choice(orList(childrenOf(n, 'quality').map(innerText)))}`
]);
tag('disablequality', (n, d) => {
	const name = d.name('qualities.xml', innerText(n));
	// An id the ruleset does not know says nothing to a reader.
	return /^[0-9a-f-]{36}$/i.test(name) ? [] : [{ text: 'Turns off the quality %', item: name }];
});
tag('freequality', (n, d) => {
	const name = d.name('qualities.xml', innerText(n));
	return /^[0-9a-f-]{36}$/i.test(name)
		? []
		: [{ text: 'The quality % costs no Karma', item: name }];
});
tag('addgear', (n) => [`Comes with ${textIn(n, 'name') ?? 'gear'}`]);
tag('addweapon', (n) => [`Comes with the weapon ${textIn(n, 'name') ?? ''}`]);
tag('addware', (n) => (textIn(n, 'name') ? [`Comes with ${textIn(n, 'name')}`] : []));
tag('martialart', (n) => [`Gives the martial art ${innerText(n)}`]);
tag('addcontact', (n) => {
	const loyalty = textIn(n, 'loyalty') ?? textIn(n, 'forcedloyalty');
	const parts = [
		...(textIn(n, 'connection') ? [`Connection ${textIn(n, 'connection')}`] : []),
		...(loyalty ? [`Loyalty ${loyalty}`] : [])
	];
	return [
		`Gives a ${childOf(n, 'free') ? 'free ' : ''}contact${parts.length ? ` (${parts.join(', ')})` : ''}`
	];
});
tag('selectcontact', (_n, d) => [`Applies to ${d.choice('one of your contacts')}`]);
tag('selectweapon', (_n, d) => [`Applies to ${d.choice('one weapon of your choice')}`]);
tag('selectarmor', (_n, d) => [`Applies to ${d.choice('one armor of your choice')}`]);
tag('selectcyberware', (_n, d) => [`Applies to ${d.choice('one piece of cyberware')}`]);
tag('selectrestricted', (_n, d) => [`Lets you own a Restricted item: ${d.choice('your choice')}`]);
for (const [name, what] of [
	['disablecyberwaregrade', 'cyberware'],
	['disablebiowaregrade', 'bioware']
] as const)
	tag(name, (n) => [{ text: `You cannot have ${what} of grade %`, item: innerText(n) }]);
tag('prototypetranshuman', (n) => [
	`${innerText(n)} point of Essence worth of bioware costs you no Essence`
]);
tag('lifestylecost', (n, d) => {
	const a = d.amount(innerText(n));
	return a.zero
		? []
		: [
				`${a.signed}% ${n.a?.lifestyle ? `${n.a.lifestyle} lifestyle` : 'lifestyle'} cost${when(n.a?.condition)}`
			];
});
tag('trustfund', (n) => [`Trust fund, level ${innerText(n)}`]);
tag('nuyenamt', (n) => {
	const amt = Number(innerText(n));
	const stolen = n.a?.condition === 'Stolen';
	return Number.isFinite(amt)
		? [`+${amt.toLocaleString('en-US')} nuyen${stolen ? ' of stolen gear' : ''}`]
		: [];
});
// Values are in karma; negative ones make room for more negative qualities.
for (const [name, what] of [
	['freepositivequalities', 'positive'],
	['freenegativequalities', 'negative']
] as const)
	tag(name, (n, d) => [
		`${d.amount(innerText(n)).plain.replace(/^-/, '')} Karma of ${what} qualities is not counted towards the limit`
	]);
tag('metageniclimit', (n) => [`You can take up to ${innerText(n)} Karma of metagenic qualities`]);
tag('restrictedgear', (n) => {
	const avail = textIn(n, 'availability') ?? innerText(n);
	const count = textIn(n, 'amount') ?? '1';
	return [
		`Buy ${count} ${count === '1' ? 'item' : 'items'} with Availability up to ${avail} at creation`
	];
});
tag('blackmarketdiscount', (_n, d) => [
	`10% off black market gear: ${d.choice('one category of your choice')}`
]);
tag('dealerconnection', (n, d) => [
	`10% off: ${d.choice(`${orList(childrenOf(n, 'category').map(innerText))} (your choice)`)}`
]);

/** Karma and skill point costs: <name>, <val>, <min>, <max>, <condition>. */
const COST_TARGETS: Record<string, (name: string) => string> = {
	attribute: (s) => (s ? attributeName(s) : 'attributes'),
	activeskill: (s) => s || 'active skills',
	skillgroup: (s) => (s ? `the ${s} skill group` : 'skill groups'),
	knowledgeskill: (s) => s || 'knowledge skills',
	skillgroupcategory: (s) => `skill groups with ${s} skills`,
	skillcategory: (s) => `${s} skills`,
	skillcategoryspecialization: (s) => `specializations of ${s} skills`
};
for (const [prefix, target] of Object.entries(COST_TARGETS))
	for (const [unit, cost] of [
		['karma', 'Karma'],
		['point', 'points']
	] as const) {
		const range = (n: XmlNodeJson) => {
			const min = textIn(n, 'min');
			const max = textIn(n, 'max');
			const levels = [
				...(min && min !== '0' ? [`from rating ${min}`] : []),
				...(max && max !== '0' ? [`up to rating ${max}`] : [])
			].join(' ');
			return (levels ? `, ${levels}` : '') + when(textIn(n, 'condition'));
		};
		tag(`${prefix}${unit}cost`, (n, d) => {
			const per = prefix === 'skillcategoryspecialization' ? 'for' : 'per level of';
			return d
				.plus(textIn(n, 'val'), `${cost} ${per} %${range(n)}`)
				.map((text) => ({ text, item: target(textIn(n, 'name') ?? '') }));
		});
		tag(`${prefix}${unit}costmin`, (n, d) =>
			d.plus(
				textIn(n, 'val'),
				`to the least ${cost} per level of ${target(textIn(n, 'name') ?? '')}${range(n)}`
			)
		);
		tag(`${prefix}${unit}costmultiplier`, (n, d) => [
			{
				text: `% cost ${d.amount(textIn(n, 'val')).plain}% of the usual ${cost}${range(n)}`,
				item: target(textIn(n, 'name') ?? '')
			}
		]);
	}

// Vehicle mods. Port of Vehicle.cs: a value with a sign changes the stat, one without sets it.
for (const [name, what] of [
	['handling', 'Handling'],
	['offroadhandling', 'off-road Handling'],
	['speed', 'Speed'],
	['offroadspeed', 'off-road Speed'],
	['accel', 'Acceleration'],
	['offroadaccel', 'off-road Acceleration'],
	['body', 'Body'],
	['pilot', 'Pilot'],
	['sensor', 'Sensor'],
	['seats', 'seats']
] as const)
	tag(name, (n, d) => {
		const raw = innerText(n).trim();
		if (/^[+-]/.test(raw)) {
			const half = /^\+Seats \* 0\.5$/.test(raw);
			return half ? ['+50% seats'] : d.plus(raw, what);
		}
		const a = d.amount(raw);
		return a.zero ? [] : [`${what[0]!.toUpperCase()}${what.slice(1)} becomes ${a.plain}`];
	});

const SPELL_RANGES: Record<string, string> = {
	T: 'Touch',
	'T (A)': 'Touch (area)',
	LOS: 'Line of sight',
	'LOS (A)': 'Line of sight (area)',
	S: 'Self',
	'S (A)': 'Self (area)'
};
export const spellRange = (range: string): string => SPELL_RANGES[range] ?? range;

/** Tags that only steer Chummer: they answer prompts, count levels or open a screen. */
const SILENT = new Set([
	'#comment',
	'selecttext',
	'selectside',
	'pushtext',
	'pushtextforqualitygroup',
	'qualitylevel'
]);

/** Whether a bonus tag has a description, or needs none. */
export const canDescribe = (name: string): boolean =>
	TAGS.has(name.toLowerCase()) || SILENT.has(name.toLowerCase());

/** Join lines that differ only in their item, in the order they first appear. */
function join(lines: Line[]): string[] {
	const out: { text: string; items?: string[] }[] = [];
	for (const l of lines) {
		if (typeof l === 'string') {
			if (!out.some((o) => !o.items && o.text === l)) out.push({ text: l });
			continue;
		}
		const same = out.find((o) => o.items && o.text === l.text);
		if (!same) out.push({ text: l.text, items: [l.item] });
		else if (!same.items!.includes(l.item)) same.items!.push(l.item);
	}
	return out.map(({ text, items }) => {
		if (!items) return text;
		// A function, so that "$" in an item is not a replacement pattern.
		let s = text.replace('%', () => items.join(', '));
		for (const all of COMPLETE) s = s.replace(all, '');
		return s.charAt(0).toUpperCase() + s.slice(1);
	});
}

/** What a <bonus> block does, one line for each effect. */
export function describeBonus(bonus: XmlNodeJson | undefined, o: DescribeOptions = {}): string[] {
	const d = new Describer(o);
	return join((bonus?.c ?? []).flatMap((n) => TAGS.get(n.n.toLowerCase())?.(n, d) ?? []));
}

const WEAPON_FIELDS: [field: string, label: string, replaces?: boolean][] = [
	['damage', 'damage'],
	['damagereplace', 'Damage becomes', true],
	['damagetype', 'Damage type becomes', true],
	['ap', 'AP'],
	['apreplace', 'AP becomes', true],
	['accuracy', 'Accuracy'],
	['accuracyreplace', 'Accuracy becomes', true],
	['rc', 'recoil compensation'],
	['pool', 'dice on attacks'],
	['smartlinkpool', 'dice on attacks with a smartlink'],
	['reach', 'Reach'],
	['modereplace', 'Firing mode becomes', true],
	['userange', 'Uses the range of', true]
];

/** What a <weaponbonus> block (ammunition) changes on the weapon. */
export function describeWeaponBonus(
	bonus: XmlNodeJson | undefined,
	o: DescribeOptions = {}
): string[] {
	const d = new Describer(o);
	return WEAPON_FIELDS.flatMap(([field, label, replaces]) => {
		const value = textIn(bonus, field)?.trim();
		if (!value) return [];
		return replaces ? [`${label} ${value.replace(/^\((.*)\)$/, '$1')}`] : d.plus(value, label);
	});
}

/** Everything a data record does: its bonus blocks, each with when it applies. */
export function describeEffects(node: XmlNodeJson | undefined, o: DescribeOptions = {}): string[] {
	if (!node) return [];
	const own = describeBonus(childOf(node, 'bonus'), o);
	const extra = (prefix: string, block: XmlNodeJson | undefined, lines: string[]) =>
		lines
			// A block that replaces the main one repeats what stays the same.
			.filter((l) => block?.a?.mode !== 'replace' || !own.includes(l))
			.map((l) => `${prefix}: ${l}`);
	// Limbs pair with a dozen others; a list that long says less than "a pair".
	const partners = (name: string) => {
		const names = childrenOf(childOf(node, name) ?? { n: name }, 'name').map(innerText);
		return names.length <= 2 ? orList(names) : '';
	};
	const bonusOf = (prefix: string, name: string) => {
		const block = childOf(node, name);
		return extra(prefix, block, describeBonus(block, o));
	};
	const pair = partners('pairinclude');
	const wirelessPair = partners('wirelesspairinclude');
	const weapon = (prefix: string, name: string) => {
		const block = childOf(node, name);
		return extra(prefix, block, describeWeaponBonus(block, o));
	};
	return [
		...bonusOf('First level', 'firstlevelbonus'),
		...own,
		...describeBonus(childOf(node, 'naturalweapons'), o),
		...weapon('Loaded', 'weaponbonus'),
		...weapon('Loaded as flechette', 'flechetteweaponbonus'),
		...bonusOf(pair ? `With ${pair}` : 'With a pair', 'pairbonus'),
		...bonusOf('Wireless on', 'wirelessbonus'),
		...bonusOf(
			wirelessPair ? `Wireless on, with ${wirelessPair}` : 'Wireless on, with a pair',
			'wirelesspairbonus'
		),
		...weapon('Wireless on', 'wirelessweaponbonus')
	];
}
