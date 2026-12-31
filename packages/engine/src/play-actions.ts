// SPDX-License-Identifier: GPL-3.0-or-later
// What a character can do in play besides the Matrix, with the dice for it: the actions in
// actions.xml, which Chummer ships but does not show, and tests from the core rulebook that the data
// leaves out. The skill pools are ports (Skill.PoolOtherAttribute); the reading of the test
// expressions is not.
import { childNode, textOf, type RulesIndex } from '@chummer/data';
import { ATTRIBUTE_TITLES } from './describe.ts';
import type { DerivedValues } from './derived.ts';
import { focusOptions, type ActiveFocus, type FocusOption } from './foci.ts';
import { closeParts, improvementParts, type Namer, type PoolPart } from './formulas.ts';
import { valueOf, type Improvement } from './improvement.ts';
import type { ImprovementType } from './improvement-types.ts';
import { bookActions, choices, splitTop, words } from './matrix-actions.ts';
import type { SkillValues } from './skills.ts';
import { penaltyParts, penaltySum, type TestPenalty } from './test-penalties.ts';

export const PLAY_GROUPS = [
	'Combat',
	'Movement',
	'Magic',
	'Resonance',
	'Vehicles',
	'Healing',
	'Edge',
	'Gear and people',
	'Other'
] as const;
export type PlayGroup = (typeof PLAY_GROUPS)[number];
export type PlayLimit = 'Physical' | 'Mental' | 'Social' | 'Astral';

export interface PlayRoll {
	/** The skill, where the action can use several. */
	name: string;
	pool: number;
	parts: PoolPart[];
	specializations: { name: string; dice: number }[];
	/** Foci that count for some spells or spirits only. */
	foci?: FocusOption[];
}

export interface PlayAction {
	id: string;
	name: string;
	group: PlayGroup;
	/** Free, Simple, Complex, Interrupt or Extended; empty where it takes no action. */
	type: string;
	initiativeCost?: number;
	edgeCost?: number;
	/** The ways to roll it, best first. Empty without a test, or when `missing` says why not. */
	rolls: PlayRoll[];
	/** Rolled with a weapon at hand: which kind, and the dice added to the weapon's. */
	weapon?: { type: 'Melee' | 'Ranged'; dice: number };
	limit?: { name: PlayLimit; value: number };
	threshold?: number;
	/** The test in words. */
	test: string;
	/** What is left to resist after it: the caster's Drain or Fading. */
	drain?: 'spirit' | 'sprite';
	missing?: string;
	text?: string;
	source?: string;
	page?: string;
}

export interface PlayActionsInput {
	rules: RulesIndex;
	attr: (abbrev: string) => number;
	skill: (
		name: string,
		attribute: string
	) => { values: SkillValues; specializations: { name: string; expertise: boolean }[] } | undefined;
	specializationBonus: number;
	improvements: readonly Improvement[];
	created: boolean;
	derived: DerivedValues;
	sustainingPenalty: number;
	testPenalties: readonly TestPenalty[];
	nameOf: Namer;
	/** The names of the martial arts techniques the character knows. */
	techniques: ReadonlySet<string>;
	/** The skills of the weapons at hand. */
	weaponSkills: readonly string[];
	/** The foci in use. */
	foci: readonly ActiveFocus[];
	/** The spirits that the tradition gives a spell category. */
	spiritsOf: (category: string) => string[];
}

/** The skills whose foci are for one category of spell or type of spirit (SR5 p. 320). */
const FOCUS_SKILLS = [
	'Summoning',
	'Binding',
	'Banishing',
	'Counterspelling',
	'Ritual Spellcasting'
];

interface Test {
	id: string;
	name: string;
	group: PlayGroup;
	type: string;
	dice: string;
	limit?: string;
	versus?: string;
	text?: string;
	source?: string;
	page?: string;
	spec?: string;
	initiativeCost?: number;
	edgeCost?: number;
	drain?: PlayAction['drain'];
	missing?: string;
}

const PILOTING =
	'{Max: {Pilot Ground Craft} or {Pilot Aircraft} or {Pilot Watercraft} or {Pilot Walker} or {Pilot Aerospace}}';

/** Tests of the core rulebook that actions.xml does not have. */
const BOOK_TESTS: Omit<Test, 'id' | 'source'>[] = [
	{
		name: 'First Aid',
		group: 'Healing',
		type: 'Complex',
		dice: '{LOG} + {First Aid}',
		limit: '{Mental}',
		versus: '{Threshold: 2}',
		text: 'Within an hour of the wound, with a medkit, whose rating also raises the limit. Each hit above 2 heals 1 box, up to the skill rating, and half of that, rounded up, through full body armor. It takes a Combat Turn for each box. Once for each set of wounds, and never after magical healing. A critical glitch does 1D3 more boxes of damage.',
		page: '205'
	},
	{
		name: 'Medicine: longer care',
		group: 'Healing',
		type: 'Extended',
		dice: '{LOG} + {Medicine}',
		limit: '{Mental}',
		text: "Each hit adds 1 die to the patient's later healing tests. It takes 10 minutes for each hour that Stun heals, or 30 minutes for each day that Physical damage heals.",
		page: '207'
	},
	{
		name: 'Stabilize a dying character',
		group: 'Healing',
		type: 'Complex',
		dice: '{LOG} + {Max: {First Aid} or {Medicine}}',
		limit: '{Mental}',
		versus: '{Threshold: 3}',
		text: 'Stops the box of damage that a dying character takes every Body minutes. Each try after the first has 2 dice less. The Stabilize spell also works, but Heal does not.',
		page: '209'
	},
	{
		name: 'Put out a fire',
		group: 'Combat',
		type: 'Complex',
		dice: '{AGI} + {INT}',
		text: 'Each hit takes 1 off the damage of the fire.',
		page: '171'
	},
	{
		name: 'Alchemy: make a preparation',
		group: 'Magic',
		type: 'Extended',
		dice: '{MAG} + {Alchemy}',
		versus: '{Spell: Force}',
		text: "Choose the Force first, which is the limit. The net hits are the preparation's potency: it lasts 2 hours for each, and then loses 1 an hour. It takes a minute for each point of Force. Then resist the spell's Drain, with 2 more for a command trigger, 1 for contact or 2 for time. It is Physical when your hits are more than your Magic.",
		page: '304'
	},
	{
		name: 'Ritual: sealing test',
		group: 'Magic',
		type: 'Extended',
		dice: '{MAG} + {Ritual Spellcasting}',
		versus: '2 × {Spell: Force}',
		text: 'Choose the Force first, which is the limit, and use at least as many drams of reagents. Then everyone who took part resists Drain of twice the hits of the ritual, at least 2. Every further Force drams take 1 off it, down to 2. It is Physical when your hits are more than your Magic.',
		page: '296'
	},
	{
		name: 'Find reagents',
		group: 'Magic',
		type: 'Extended',
		dice: '{MAG} + {Alchemy}',
		limit: '{Mental}',
		text: 'After an hour of searching: 1 dram for every 2 hits in a place that fits your tradition, and for every 4 hits elsewhere.',
		page: '317'
	},
	{
		name: 'Buy gear on the black market',
		group: 'Gear and people',
		type: '',
		dice: '{CHA} + {Negotiation}',
		limit: '{Social}',
		versus: 'the item’s Availability',
		text: 'Every 25% you pay on top of the price adds 1 die, up to 12. The delivery time is divided by the net hits: 6 hours up to 100¥, a day up to 1,000¥, 2 days up to 10,000¥, a week up to 100,000¥ and a month above that. A tie doubles it. After a failure you can try again once twice the time has passed.',
		page: '418'
	},
	{
		name: 'Fence: find a buyer',
		group: 'Gear and people',
		type: 'Extended',
		dice: '{CHA} + {Etiquette}',
		limit: '{Social}',
		versus: '{Threshold: 10}',
		text: "One roll for each delivery time of the item. The item's Availability helps as a teamwork test. A contact who buys such goods pays 5% of the price for each point of Loyalty, without a test.",
		page: '418'
	},
	{
		name: 'Fence: agree on the price',
		group: 'Gear and people',
		type: '',
		dice: '{CHA} + {Negotiation}',
		limit: '{Social}',
		versus: '{CHA} + {Negotiation}',
		text: 'The offer starts at 25% of the price. Each of your net hits adds 5%, and each net hit of the buyer takes off 5%.',
		page: '418'
	},
	...(
		[
			['Bluff', 'Con', '{CHA} + {Con}', '139'],
			['Fit in', 'Etiquette', '{CHA} + {Perception}', '141'],
			['Impersonate', 'Impersonation', '{INT} + {Perception}', '139'],
			['Threaten', 'Intimidation', '{CHA} + {WIL}', '139'],
			['Lead', 'Leadership', '{WIL} + {Leadership}', '141'],
			['Bargain', 'Negotiation', '{CHA} + {Negotiation}', '139'],
			['Perform', 'Performance', '{CHA} + {WIL}', '141']
		] as const
	).map(([name, skill, versus, page]): Omit<Test, 'id' | 'source'> => ({
		name: `${name} (${skill})`,
		group: 'Gear and people',
		type: '',
		dice: `{CHA} + {${skill}}`,
		limit: '{Social}',
		versus,
		page
	}))
];

/** What the book says and the data leaves out. */
const MORE: Record<string, string> = {
	'Activate Focus': 'Deactivating one is a Free Action (SR5 p. 318, errata).',
	'Multiple Attacks':
		'Dice from Edge count before the pool is split, and one point of Edge rolls the misses of both pools again (SR5 p. 196, errata).',
	Ramming:
		"In a chase the target resists damage of your vehicle's Body plus the net hits, and your vehicle resists half its Body (SR5 p. 204). Otherwise the damage goes by the speed in metres a turn: half the Body up to 10, Body up to 50, twice it up to 200, 3 times up to 300, 5 times up to 500 and 10 times above, and your vehicle resists half of it. Then keep control with a Vehicle Test: 2 hits for you, 3 for the other driver (SR5 p. 203).",
	'Catch-Up/Break Away':
		'Ranges in a Speed environment: Short to 10 m, Medium to 50, Long to 150, Extreme to 300. In a Handling environment: 5, 20, 80 and 150 m (SR5 p. 204).',
	Stunt: 'A failure also puts a pursuer one range category further behind.',
	'Throw Weapon (Grenade)':
		'A grenade that misses scatters: see Scatter. Each hit brings it 1 m closer.',
	Binding:
		'It takes an hour for each point of Force, and 25 drams of reagents for each. A spirit whose Force is above your Magic does Physical Drain.',
	Summoning:
		'A spirit whose Force is above your Magic does Physical Drain. Its Force can be up to twice your Magic.'
};

/** The group an action of the data belongs in. */
function groupOf(name: string, dice: string, type: string, edge: number): PlayGroup | undefined {
	// Cast from the Magic tab, rolled by the GM, or listed with the defenses.
	if (/ IC$|^(Cast Spell|Reckless Spellcasting|Thread Complex Form|Sprite Power)/.test(name))
		return undefined;
	if (/Defense$|^Resist Surprise$|^Use Skill$/.test(name)) return undefined;
	if (edge) return 'Edge';
	if (/Vehicle|Rigger|Sensors|Ramming|Stunt|Cut-Off|Catch-Up|Compensate for Noise/.test(name))
		return 'Vehicles';
	if (/Sprite|Complex Form/.test(name)) return 'Resonance';
	if (/\{MAG\}/.test(dice) || /Spirit|Focus|Astral|Assens|Shift Perception/.test(name))
		return 'Magic';
	if (/^(Run|Sprint|Evade|Stand Up|Drop Prone|Kip-Up)$/.test(name)) return 'Movement';
	if (/Hide Gear|Playing Possum/.test(name)) return 'Gear and people';
	if (
		/^(Change (Linked )?Device|Drop Object|Gesture|Speak|Observe|Pick Up|Use Simple)/.test(name) ||
		!type
	)
		return 'Other';
	return 'Combat';
}

const NAMES: Record<string, string> = {
	'Spirit: Summoning': 'Summoning',
	'Icon: Rating': 'Level'
};
/** What the sheet cannot know before the roll, such as the Force of a spell, in words. */
const say = (text: string) =>
	words(
		text
			.replace(/\{(Spirit|Spell): (Force|Drain)\}/g, '{$2}')
			.replace(/\{(Spirit: Summoning|Icon: Rating)\}/g, (_, k: string) => `{${NAMES[k]}}`)
			.replace(/\{Improvement Value: ([^{}]*)\}/g, '{bonuses}')
			.replace(/\{Vehicle: Skill\}/g, '{piloting skill}')
			.replace(/\{Weapon: Skill\}/g, '{weapon skill}')
	).replace(/\b(Weapon|Vehicle|Spell|Action|Gear|Min): /g, '');

/**
 * What a martial arts action still needs. CHUMMER: the data marks these actions but not what unlocks
 * them, so it is the technique of the same name, or any martial art where there is none.
 */
export function lockedOf(
	name: string,
	known: { rules: RulesIndex; techniques: ReadonlySet<string> }
): string | undefined {
	// "Throw Person (Simple)" and "Shadow Block v. Dodge" are ways to use one technique.
	const own = name.replace(/ (?:\([^)]*\)|v\. .*)$/, '');
	const names = (known.rules.bundle.files['martialarts.xml']?.techniques ?? []).map((t) => t.name);
	const fits = names.filter((n) => n === own || n.startsWith(`${own} (`) || n.endsWith(`(${own})`));
	if (!fits.length) return known.techniques.size ? undefined : 'Needs a martial art';
	return fits.some((n) => known.techniques.has(n))
		? undefined
		: `Needs the martial arts technique ${own}`;
}

export function playActions(input: PlayActionsInput): PlayAction[] {
	const { attr, derived } = input;
	const LIMIT: Record<PlayLimit, number> = {
		Physical: derived.limitPhysical,
		Mental: derived.limitMental,
		Social: derived.limitSocial,
		Astral: derived.limitAstral
	};

	/** The ways to roll an expression such as "{MAG} + {Max: {First Aid} or {Medicine}}". */
	function rollsOf(t: Test): { rolls: PlayRoll[]; missing?: string } {
		const terms = splitTop(
			t.dice
				.replace('{Vehicle: Skill}', PILOTING)
				.replace(
					'{Weapon: Skill}',
					`{Max: ${input.weaponSkills.map((n) => `{${n}}`).join(' or ')}}`
				),
			/^ [+-] /
		).map((x) => ({
			sign: x.by === '-' ? -1 : 1,
			options: choices(x.text).map((c) => NAMES[c] ?? c)
		}));
		const attribute = terms.flatMap((x) => x.options).find((c) => ATTRIBUTE_TITLES[c]) ?? '';
		const fixed: PoolPart[] = [];
		let skills: {
			name: string;
			values: SkillValues;
			specializations: PlayRoll['specializations'];
		}[] = [];
		let missing: string | undefined;
		for (const { sign, options } of terms) {
			const first = options[0] ?? '';
			// Bonuses that depend on the target.
			if (first.startsWith('Target: ')) continue;
			if (/^\d+$/.test(first))
				fixed.push({ label: 'For this action', value: sign * Number(first) });
			else if (ATTRIBUTE_TITLES[first]) {
				const value = attr(first);
				if (value <= 0) return { rolls: [], missing: `Needs ${ATTRIBUTE_TITLES[first]}` };
				fixed.push({ label: ATTRIBUTE_TITLES[first], value });
			} else if (first.startsWith('Improvement Value: ')) {
				const type = first.slice('Improvement Value: '.length) as ImprovementType;
				const v = valueOf(input.improvements, type, { created: input.created });
				fixed.push(...closeParts(improvementParts(v.used, input.nameOf), v.value));
			} else {
				const known = options.flatMap((name) => {
					const s = input.skill(name, attribute);
					return s ? [{ name, ...s }] : [];
				});
				// Such as the skill of a target, which the sheet does not know.
				if (!known.length) return { rolls: [] };
				const usable = known.filter((s) => s.values.rating > 0 || s.values.canDefault);
				if (!usable.length) missing = `Needs the ${options.join(' or ')} skill`;
				const trained = usable.filter((s) => s.values.rating > 0);
				skills = (trained.length ? trained : usable.slice(0, 1)).map((s) => ({
					...s,
					specializations: s.specializations.map((x) => ({
						name: x.name,
						dice: input.specializationBonus + (x.expertise ? 1 : 0)
					}))
				}));
			}
		}
		if (missing) return { rolls: [], missing };
		const hurt = [
			{ label: 'Wounds', value: derived.woundModifier },
			{ label: 'Sustaining', value: input.sustainingPenalty },
			...penaltyParts(
				input.testPenalties,
				attribute,
				t.limit === '{Social}' ? 'Social Active' : undefined
			)
		].filter((p) => p.value);
		const finish = (name: string, own: PoolPart[], specs: PlayRoll['specializations']) => {
			const parts = [...fixed, ...own, ...hurt];
			return { name, parts, pool: Math.max(0, penaltySum(parts)), specializations: specs };
		};
		if (!skills.length) return { rolls: [finish('', [], [])] };
		return {
			rolls: skills
				.map((s) => {
					const v = s.values;
					const own = s.specializations.find((x) => x.name === t.spec);
					const foci = FOCUS_SKILLS.includes(s.name)
						? focusOptions(
								input.foci,
								`${s.name} Focus`,
								v.focusDice,
								/^(Summon|Bind|Banish)ing$/.test(s.name) ? input.spiritsOf : undefined
							)
						: [];
					const roll = finish(
						s.name,
						[
							v.rating > 0
								? { label: s.name, value: v.rating }
								: { label: `${s.name} (defaulting)`, value: v.defaultModifier },
							...(v.poolModifiers ? [{ label: 'Modifiers', value: v.poolModifiers }] : []),
							...(own ? [{ label: `Specialization: ${own.name}`, value: own.dice }] : [])
						],
						own ? [] : s.specializations
					);
					return foci.length ? { ...roll, foci } : roll;
				})
				.sort((a, b) => b.pool - a.pool)
		};
	}

	const tests: Test[] = [];
	for (const r of bookActions(input.rules)) {
		if (r.category === 'Matrix' || childNode(r.node, 'hide')) continue;
		const test = childNode(r.node, 'test');
		// The data leaves the dice of a plain Vehicle Test open (SR5 p. 199).
		const raw =
			r.name === 'Make Vehicle Test' ? '{REA} + {Vehicle: Skill}' : (textOf(test, 'dice') ?? '');
		const [dice = '', versus = ''] = /^(None|Variable)$/.test(raw) ? [] : raw.split(' v. ');
		const type = (textOf(r.node, 'type') ?? '').replace(/^No$/, '');
		const edgeCost = Number(textOf(r.node, 'edgecost') ?? 0);
		const group = groupOf(r.name, dice, type, edgeCost);
		// Those with boosts add to a defense test: see defense.ts.
		if (!group || childNode(r.node, 'boosts')) continue;
		const locked = childNode(r.node, 'requireunlock') && lockedOf(r.name, input);
		tests.push({
			id: r.id ?? r.name,
			name: r.name,
			group,
			type,
			dice,
			limit: textOf(test, 'limit'),
			versus,
			text: [textOf(test, 'bonusstring'), MORE[r.name]].filter(Boolean).join(' '),
			source: r.source,
			page: r.page,
			spec: textOf(r.node, 'specname'),
			initiativeCost: Number(textOf(r.node, 'initiativecost') ?? 0),
			edgeCost,
			...(/^(Summoning|Binding|Banish Spirit)$/.test(r.name) ? { drain: 'spirit' as const } : {}),
			...(/^(Compile|Register|Decompile) Sprite$/.test(r.name) ? { drain: 'sprite' as const } : {}),
			...(locked ? { missing: locked } : {})
		});
	}
	const books = input.rules.bundle.enabledBooks;
	if (!books.length || books.includes('SR5'))
		for (const t of BOOK_TESTS) tests.push({ ...t, id: `book-${t.name}`, source: 'SR5' });

	return tests
		.map((t): PlayAction => {
			// "{Action: Melee Attack} + 2" and "{AGI} + {Weapon: Skill}" are rolled with a weapon.
			const melee = /^\{Action: Melee Attack\}(?: \+ (\d+))?$/.exec(t.dice);
			const weapon: PlayAction['weapon'] = melee
				? { type: 'Melee', dice: Number(melee[1] ?? 0) }
				: t.dice === '{AGI} + {Weapon: Skill}'
					? { type: t.name === 'Melee Attack' ? 'Melee' : 'Ranged', dice: 0 }
					: /^\{Action: Fire /.test(t.dice)
						? { type: 'Ranged', dice: 0 }
						: undefined;
			const { rolls, missing } =
				t.missing || !t.dice || weapon
					? { rolls: [] as PlayRoll[], missing: t.missing }
					: rollsOf(t);
			const named = /^\{(Physical|Mental|Social|Astral)\}$/.exec(t.limit ?? '')?.[1] as
				PlayLimit | undefined;
			const threshold = /^\{Threshold: (\d+)\}$/.exec(t.versus ?? '')?.[1];
			const text = t.text ? say(t.text) : '';
			return {
				id: t.id,
				name: say(t.name),
				group: t.group,
				type: t.type,
				...(t.initiativeCost ? { initiativeCost: t.initiativeCost } : {}),
				...(t.edgeCost ? { edgeCost: t.edgeCost } : {}),
				rolls,
				...(weapon && !missing ? { weapon } : {}),
				...(named ? { limit: { name: named, value: LIMIT[named] } } : {}),
				...(threshold ? { threshold: Number(threshold) } : {}),
				test: t.dice
					? say(t.dice) +
						(t.limit ? ` [${say(t.limit)}]` : '') +
						(threshold ? ` (${threshold})` : t.versus ? ` v. ${say(t.versus)}` : '')
					: '',
				...(t.drain ? { drain: t.drain } : {}),
				...(missing ? { missing } : {}),
				...(text ? { text } : {}),
				source: t.source,
				page: t.page
			};
		})
		.sort((a, b) => a.name.localeCompare(b.name));
}
