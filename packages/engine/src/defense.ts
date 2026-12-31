// SPDX-License-Identifier: GPL-3.0-or-later
// The dice a character has when something is done to them: attacks, spells, toxins and the like.
// The pools are ports of Chummer/Backend/Characters/Character.cs; the interrupts come from
// actions.xml, which Chummer ships but does not show.
import type { RulesIndex } from '@chummer/data';
import { childNode, childNodes, textOf } from '@chummer/data';
import { standardRound } from '@chummer/expr';
import type { Character } from './character.ts';
import { computeArmor, type DerivedInput, type DerivedValues } from './derived.ts';
import {
	closeParts,
	improvementParts,
	type Formula,
	type Namer,
	type PoolPart
} from './formulas.ts';
import { valueOf } from './improvement.ts';
import type { ImprovementType } from './improvement-types.ts';
import { bookActions } from './matrix-actions.ts';
import { lockedOf } from './play-actions.ts';
import { penaltyParts, penaltySum, type TestPenalty } from './test-penalties.ts';

/** A test of the character against something. */
export interface ResistTest {
	id: string;
	name: string;
	/** Null when the character is immune. */
	pool: number | null;
	parts: PoolPart[];
	limit?: 'Physical' | 'Mental';
	/** What it is rolled against and what the hits do. */
	note: string;
	/** Damage: AP comes off the dice, but no more than the armor, and the hits come off the damage. */
	armor?: number;
	/** Damage of a fall: a box for each metre, always with this AP. */
	fall?: { ap: number };
	/** The dice for spell defense that a magician can add, from Counterspelling (SR5 p. 294). */
	spellDefense?: Formula & { total: number };
}

/** An Interrupt action that adds dice to a defense test. */
export interface Interrupt {
	id: string;
	name: string;
	/** What it takes off the Initiative Score. */
	cost: number;
	dice: number;
	parts: PoolPart[];
	limit?: { name: string; value: number };
	/** Only against melee attacks. */
	meleeOnly: boolean;
	/** Lasts for the rest of the Combat Turn, not one attack. */
	wholeTurn: boolean;
	/** Also helps against suppressive fire. */
	suppressive: boolean;
	source?: string;
	page?: string;
}

export interface Defenses {
	/** Against an attack that the character sees coming. */
	attack: Formula & { total: number };
	surprise: Formula & { total: number };
	suppressive: Formula & { total: number };
	interrupts: Interrupt[];
	resist: ResistTest[];
	/** The longest reach the character has ready, to compare with the attacker's. */
	reach: number;
}

export interface DefenseInput {
	doc: Character;
	rules: RulesIndex;
	derivedInput: DerivedInput;
	derived: DerivedValues;
	nameOf: Namer;
	sustainingPenalty: number;
	testPenalties: readonly TestPenalty[];
	/** The rating of a skill, with the bonuses and the specialization that go with it. */
	skill: (name: string, specialization?: string) => PoolPart[];
	/** The dice against spells of a category that can be shared out each turn, if any. */
	spellDefense: (category: string) => PoolPart[];
	/** The melee weapons at hand. */
	melee: { name: string; skill: string; accuracy: number; reach: number; bonus: PoolPart[] }[];
}

const SPELL: ImprovementType = 'SpellResistance';

export function defenses(input: DefenseInput): Defenses {
	const { doc, rules, derivedInput, derived, nameOf } = input;
	const list = derivedInput.improvements;
	const o = { created: derivedInput.created };
	const attr = derivedInput.attributeTotal;
	const at = (abbrev: string): PoolPart => ({ label: abbrev, value: attr(abbrev) });
	const bonus = (...types: ImprovementType[]): PoolPart[] => {
		const found = types.map((t) => valueOf(list, t, o));
		return closeParts(
			found.flatMap((f) => improvementParts(f.used, nameOf)),
			standardRound(found.reduce((n, f) => n + f.value, 0))
		);
	};
	const hurt = [
		{ label: 'Wounds', value: derived.woundModifier },
		{ label: 'Sustaining', value: input.sustainingPenalty },
		...penaltyParts(input.testPenalties, 'REA')
	].filter((p) => p.value);
	const sum = (parts: PoolPart[]) => ({ parts, total: Math.max(0, penaltySum(parts)) });
	const has = (type: ImprovementType) => valueOf(list, type, o).used.length > 0;

	const resist: ResistTest[] = [];
	const add = (
		id: string,
		name: string,
		note: string,
		parts: PoolPart[],
		more: Partial<ResistTest> = {}
	) => resist.push({ id, name, note, parts, pool: Math.max(0, penaltySum(parts)), ...more });

	// Port of Character.cs: DamageResistancePool with GetArmorRating for each kind of damage.
	// CHUMMER: Chummer adds these armors to indirect spells only; here they are rolled by damage type.
	for (const [id, name, type, note] of [
		[
			'fire',
			'Fire damage',
			'FireArmor',
			'If the attack did damage, the armor can catch fire: roll its rating, less the AP, against the net hits. A fire does 3 damage at the end of the Combat Turn and 1 more each turn after. Agility + Intuition puts it out, 1 damage for each hit (SR5 p. 171).'
		],
		[
			'cold',
			'Cold damage',
			'ColdArmor',
			'Then roll the rating of armor that was hit. Without a hit it breaks until it is repaired (SR5 p. 170).'
		],
		[
			'electricity',
			'Electricity damage',
			'ElectricityArmor',
			'If it does damage: 1 die less on all actions and defense tests for a Combat Turn, but not on resisting damage, and 5 off the Initiative Score. More hits only make it last longer (SR5 p. 171).'
		],
		[
			'acid',
			'Acid damage',
			'AcidArmor',
			'It takes 1 off the rating of the armor it hits, and does the damage again each Combat Turn with 1 less, until it is washed off (SR5 p. 170).'
		],
		[
			'falling',
			'Falling damage',
			'FallingArmor',
			'A fall of more than 3 metres does 1 box of Physical damage for each metre, with an AP of -4. The GM can lower it for a soft landing (SR5 p. 172).'
		]
	] as const) {
		const total = computeArmor(derivedInput, type).value;
		const extra = total - derived.armor;
		add(
			id,
			name,
			`Body and armor. Take the ${id === 'falling' ? 'AP' : "attack's AP"} off the dice first. ${note}`,
			[
				{ label: 'Body', value: derived.damageResistance - derived.armor - resistance() },
				{ label: 'Armor', value: derived.armor },
				...(extra ? [{ label: `Armor against ${id}`, value: extra }] : []),
				...bonus('DamageResistance')
			],
			{ armor: total, ...(id === 'falling' ? { fall: { ap: -4 } } : {}) }
		);
	}
	function resistance() {
		return standardRound(valueOf(list, 'DamageResistance', o).value);
	}

	// Port of Character.cs: the SpellDefense pools. An A.I. has no body to resist with.
	const body: PoolPart = doc.ai ? { label: 'BOD', value: 0 } : at('BOD');
	const spell = (
		id: string,
		name: string,
		note: string,
		attributes: PoolPart[],
		own: ImprovementType,
		category: string
	) => {
		const dice = sum(input.spellDefense(category));
		add(
			id,
			name,
			note,
			[...attributes, ...bonus(SPELL, own)],
			dice.total ? { spellDefense: dice } : {}
		);
	};
	spell(
		'direct-physical',
		'Direct combat spell, physical',
		'Against the caster. Net hits of the caster are the damage, and there is no second roll to resist it (SR5 p. 283).',
		[body],
		'DirectPhysicalSpellResist',
		'Combat'
	);
	spell(
		'direct-mana',
		'Direct combat spell, mana',
		'Against the caster. Net hits of the caster are the damage, and there is no second roll to resist it (SR5 p. 283).',
		[at('WIL')],
		'DirectManaSpellResist',
		'Combat'
	);
	{
		// Port of SpellDefenseIndirectSoak.
		const armor = computeArmor(derivedInput, SPELL).value;
		add(
			'indirect',
			'Indirect combat spell, damage',
			'After the defense test. Take the AP, which is the Force, off the dice first (SR5 p. 283).',
			[body, { label: 'Armor', value: armor }, ...bonus('DamageResistance')],
			{ armor }
		);
	}
	spell(
		'detection',
		'Active detection spell',
		'A passive detection spell allows no roll (SR5 p. 285).',
		[at('LOG'), at('WIL')],
		'DetectionSpellResist',
		'Detection'
	);
	resist[resist.length - 1]!.limit = 'Mental';
	const tie = 'A tie resists the illusion (SR5 p. 290).';
	spell(
		'illusion-mana',
		'Mana illusion',
		tie,
		[at('LOG'), at('WIL')],
		'ManaIllusionResist',
		'Illusion'
	);
	spell(
		'illusion-physical',
		'Physical illusion',
		tie,
		[at('LOG'), at('INT')],
		'PhysicalIllusionResist',
		'Illusion'
	);
	spell(
		'manipulation-mental',
		'Mental manipulation',
		'Against the caster (SR5 p. 292).',
		[at('LOG'), at('WIL')],
		'MentalManipulationResist',
		'Manipulation'
	);
	spell(
		'manipulation-physical',
		'Physical manipulation',
		'Against the caster (SR5 p. 292).',
		[body, doc.ai ? { label: 'STR', value: 0 } : at('STR')],
		'PhysicalManipulationResist',
		'Manipulation'
	);
	for (const a of ['BOD', 'AGI', 'REA', 'STR', 'CHA', 'INT', 'LOG', 'WIL'] as const)
		spell(
			`decrease-${a}`,
			`Decrease Attribute (${a})`,
			'Against the caster (SR5 p. 288).',
			[a === 'BOD' ? body : at(a), at('WIL')],
			`Decrease${a}Resist`,
			'Health'
		);

	// Port of Character.cs: ToxinContactResist to PathogenInjectionResist, FatigueResist,
	// RadiationResist and SonicResist.
	for (const [kind, name, note] of [
		['Toxin', 'Toxin', 'Each hit takes 1 off the Power.'],
		['Pathogen', 'Disease', 'Each hit takes 1 off the Power.']
	] as const)
		for (const [vector, said] of [
			['Contact', 'contact'],
			['Ingestion', 'swallowed'],
			['Inhalation', 'breathed in'],
			['Injection', 'injected']
		] as const) {
			const immune = doc.ai || has(`${kind}${vector}Immune`);
			add(
				`${kind}-${vector}`,
				`${name}, ${said}`,
				immune ? 'Immune' : note,
				immune ? [] : [at('BOD'), at('WIL'), ...bonus(`${kind}${vector}Resist`)],
				immune ? { pool: null } : {}
			);
		}
	add('fatigue', 'Fatigue', 'Resists fatigue damage.', [
		at('BOD'),
		at('WIL'),
		...bonus('FatigueResist')
	]);
	add('radiation', 'Radiation', 'Resists radiation damage.', [
		at('BOD'),
		at('WIL'),
		...bonus('RadiationResist')
	]);
	add('sonic', 'Sonic damage', 'Resists sonic damage.', [at('WIL'), ...bonus('SonicResist')]);

	// ---------------------------------------------------------------- interrupts
	const techniques = new Set(doc.martialArts.flatMap((m) => m.techniques.map((t) => t.name)));
	const interrupts: Interrupt[] = [];
	for (const r of bookActions(rules)) {
		if (r.category === 'Matrix') continue;
		const cost = Number(textOf(r.node, 'initiativecost') ?? 0);
		const boosts = childNodes(childNode(r.node, 'boosts'), 'boost');
		if (!cost || !boosts.length || textOf(r.node, 'type') !== 'Interrupt') continue;
		if (childNode(r.node, 'requireunlock') && lockedOf(r.name, { rules, techniques })) continue;
		const first = boosts[0]!;
		const dice = /^\{(.*)\}$/.exec(textOf(first, 'dicebonus') ?? '')?.[1] ?? '';
		const spec = textOf(r.node, 'specname') || undefined;
		const targets = boosts.map((b) => textOf(b, 'name'));
		const base = {
			cost,
			// CHUMMER: the data has Dodge help against melee attacks only. The book says "incoming
			// attacks" (SR5 p. 168).
			meleeOnly: !targets.includes('Ranged Defense') && r.name !== 'Dodge',
			wholeTurn: textOf(first, 'duration') === 'Rest of Turn',
			suppressive: targets.includes('Suppressive Fire Defense'),
			source: r.source,
			page: r.page
		};
		const limitName = /^\{(Physical|Mental)\}$/.exec(textOf(first, 'addlimit') ?? '')?.[1];
		const limit = limitName
			? {
					limit: {
						name: limitName,
						value: limitName === 'Physical' ? derived.limitPhysical : derived.limitMental
					}
				}
			: {};
		const push = (id: string, name: string, parts: PoolPart[], more: Partial<Interrupt> = {}) => {
			const total = penaltySum(parts);
			if (total > 0) interrupts.push({ id, name, dice: total, parts, ...base, ...limit, ...more });
		};
		if (dice === 'Weapon: Skill')
			for (const w of input.melee) {
				if (w.skill === 'Unarmed Combat') continue;
				push(
					`${r.id}-${w.name}`,
					`${r.name} with ${w.name}`,
					[...input.skill(w.skill, spec), ...w.bonus],
					w.accuracy > 0 ? { limit: { name: 'Accuracy', value: w.accuracy } } : {}
				);
			}
		else if (/^[A-Z]{3}$/.test(dice)) push(r.id ?? r.name, r.name, [at(dice)]);
		else push(r.id ?? r.name, r.name, input.skill(dice, spec));
	}

	return {
		// Port of Character.cs: Dodge.
		attack: sum([at('REA'), at('INT'), ...bonus('Dodge'), ...hurt]),
		// Port of Character.cs: Surprise.
		surprise: sum([at('REA'), at('INT'), ...bonus('Surprise'), ...hurt]),
		// SR5 p. 179: Reaction + Edge, with the full Edge even after some is spent.
		suppressive: sum([at('REA'), at('EDG'), ...hurt]),
		interrupts: interrupts.sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name)),
		resist,
		reach: Math.max(0, ...input.melee.map((w) => w.reach))
	};
}
