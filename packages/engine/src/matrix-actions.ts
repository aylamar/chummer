// SPDX-License-Identifier: GPL-3.0-or-later
// Matrix actions with their dice pools and limits, from the Matrix actions in actions.xml. Chummer
// ships the data and the ActionDicePool improvement but shows neither, so the reading of the test
// expressions here is not a port. The skill pools in them are (Skill.PoolOtherAttribute).
import { childNode, textOf, type DataRecord, type RulesIndex } from '@chummer/data';
import type { Character, Cyberware, Gear } from './character.ts';
import { ATTRIBUTE_TITLES } from './describe.ts';
import type { Improvement } from './improvement.ts';
import {
	MATRIX_ATTRIBUTES,
	MATRIX_ATTRIBUTE_NAMES,
	type MatrixAttribute,
	type MatrixDevice
} from './matrix.ts';
import type { PoolPart } from './formulas.ts';
import type { SkillValues } from './skills.ts';
import { penaltyParts, type TestPenalty } from './test-penalties.ts';

/** Grid Overwatch finds the character at this Overwatch Score (SR5 p. 232). */
export const CONVERGENCE = 40;
/** The highest score the counter takes. */
export const OVERWATCH_MAX = 99;

export interface MatrixAction {
	id: string;
	name: string;
	/** Free, Simple, Complex, Interrupt or Extended. */
	type: string;
	/** What an Interrupt action takes off the Initiative Score. */
	initiativeCost?: number;
	/** The dice, or null when the action has no test or the character can't take it. */
	pool: number | null;
	parts: PoolPart[];
	/** Dice for a specialization that may fit, depending on the target. */
	specializations: { name: string; dice: number }[];
	/** Trying for more marks at once, and the dice that costs. */
	marks: { name: string; dice: number }[];
	limit?: { name: string; value: number };
	/** Hits needed. */
	threshold?: number;
	/** The test in words, such as "Logic + Hacking [Sleaze] v. Intuition + Firewall". */
	test: string;
	/** What the other side rolls, in words. */
	opposed?: string;
	/** The target's hits raise the Overwatch Score: an illegal action, one limited by Attack or Sleaze. */
	overwatch: boolean;
	/** Why the character can't take the action. */
	missing?: string;
	text?: string;
	source?: string;
	page?: string;
}

/** Dice to resist what others do in the Matrix. */
export interface MatrixDefense {
	id: string;
	name: string;
	pool: number | null;
	parts: PoolPart[];
	/** The actions it resists. */
	against: string[];
	missing?: string;
}

export interface MatrixPlay {
	/** The device the character acts through; `chosen` when the player made it the active one. */
	persona?: { id: string; name: string; chosen: boolean };
	actions: MatrixAction[];
	defenses: MatrixDefense[];
	/** Dice to resist damage taken in the Matrix. No wounds count, and neither does Full Matrix Defense. */
	resist: { id: string; name: string; pool: number; parts: PoolPart[]; note: string }[];
	/** Noise that a running program takes off. */
	noiseReduction?: { label: string; value: number };
	/** What Full Matrix Defense adds to every defense for the rest of the Combat Turn. */
	fullDefense?: { dice: number; initiativeCost: number };
}

export interface MatrixActionsInput {
	rules: RulesIndex;
	devices: readonly MatrixDevice[];
	attr: (abbrev: string) => number;
	/** An active skill used with an attribute that need not be its own. */
	skill: (
		name: string,
		attribute: string
	) => { values: SkillValues; specializations: { name: string; expertise: boolean }[] } | undefined;
	specializationBonus: number;
	improvements: readonly Improvement[];
	woundModifier: number;
	sustainingPenalty: number;
	/** Technomancers notice more in the Matrix, and echoes may protect them. */
	technomancer?: boolean;
	echoes?: readonly string[];
	testPenalties?: readonly TestPenalty[];
}

/**
 * Whether the character runs Baby Monitor, which tells its user the Overwatch Score (SR5 p. 245): in
 * a device, as an A.I.'s own program, or from the echo Resonance [Program].
 */
export function runsBabyMonitor(doc: Character): boolean {
	const name = 'Baby Monitor';
	const inGear = (list: readonly Gear[]): boolean =>
		list.some((g) => g.equipped && (g.name === name || inGear(g.children)));
	const inWare = (list: readonly Cyberware[]): boolean =>
		list.some((w) => inGear(w.gear) || inWare(w.children));
	return (
		inGear(doc.gear) ||
		inWare(doc.cyberware) ||
		doc.aiPrograms.some((p) => p.name === name) ||
		doc.metamagics.some((m) => m.extra === name)
	);
}

/** Programs that add 2 to the limit of one action while they run (SR5 p. 245 and 246). */
const LIMIT_PROGRAMS: Record<string, string> = {
	'Edit File': 'Edit',
	'Hack on the Fly': 'Exploit',
	'Trace Icon': 'Track'
};
const TRACE = 'Trace Icon';

const NO_PERSONA = 'Needs a commlink, deck or living persona';

const MARKS = / \((\d) Marks?\)$/;
/** An action's name without the marks it tries for: "Brute Force (2 Marks)" is Brute Force. */
export const matrixActionName = (name: string) => name.replace(MARKS, '');

/** Actions of the ruleset's books. Port of the list in AddImprovementCollection.actiondicepool. */
export function bookActions(rules: RulesIndex, category?: string): DataRecord[] {
	const books = new Set(rules.bundle.enabledBooks);
	return (rules.bundle.files['actions.xml']?.actions ?? []).filter(
		(r) =>
			(!category || r.category === category) && (!books.size || !r.source || books.has(r.source))
	);
}

/**
 * The device the character's persona runs on: an A.I.'s home node, the active one, a living
 * persona, or else the best one that can form a persona.
 */
export function personaDevice(devices: readonly MatrixDevice[]): MatrixDevice | undefined {
	const sum = (d: MatrixDevice) => MATRIX_ATTRIBUTES.reduce((n, a) => n + d[a], 0);
	return (
		devices.find((d) => d.homeNode) ??
		devices.find((d) => d.active) ??
		devices.find((d) => d.name === 'Living Persona') ??
		devices.filter((d) => d.commlink).toSorted((a, b) => sum(b) - sum(a))[0]
	);
}

/** Split at a separator outside braces, keeping what separated each piece. */
export function splitTop(text: string, separator: RegExp): { by: string; text: string }[] {
	const out = [{ by: '', text: '' }];
	let depth = 0;
	for (let i = 0; i < text.length; i++) {
		const found = depth === 0 ? separator.exec(text.slice(i))?.[0] : undefined;
		if (found) {
			out.push({ by: found.trim(), text: '' });
			i += found.length - 1;
			continue;
		}
		if (text[i] === '{') depth++;
		if (text[i] === '}') depth--;
		out[out.length - 1]!.text += text[i];
	}
	return out.map((p) => ({ ...p, text: p.text.trim() }));
}

/** "{Max: {Hacking} or {Cybercombat}}" as its choices; anything else as the only one. */
export function choices(token: string): string[] {
	const max = /^\{Max: (.*)\}$/.exec(token)?.[1];
	return (max ? splitTop(max, /^ or /).map((c) => c.text) : [token]).map((c) =>
		c.replace(/^\{(.*)\}$/, '$1')
	);
}

/** "Icon: Data Processing" to its key. */
const iconAttribute = (token: string): MatrixAttribute | undefined =>
	MATRIX_ATTRIBUTES.find((a) => token === `Icon: ${MATRIX_ATTRIBUTE_NAMES[a]}`);

const DEFENSE = /^([A-Z]{3}) (Attack|Sleaze|Data Processing|Firewall) Defense$/;

/** An expression or description from the data as a person would write it. */
export function words(text: string): string {
	return text
		.replace(/\{Action: ([^{}]*)\}/g, (_, name: string) =>
			name.replace(DEFENSE, (_, a: string, icon: string) => `{${a}} + ${icon}`)
		)
		.replace(/\{Max: /g, '{')
		.replace(/\{(\w+)\}/g, (_, a: string) => ATTRIBUTE_TITLES[a] ?? a)
		.replace(/\b(Icon|Target|Threshold): /g, '')
		.replace(/[{}]/g, '')
		.replace(/ \* /g, ' × ')
		.trim();
}

export function matrixActions(input: MatrixActionsInput): MatrixPlay {
	const { rules, attr } = input;
	const persona = personaDevice(input.devices);
	const records = bookActions(rules, 'Matrix').filter((r) => !childNode(r.node, 'hide'));
	/** Specializations that name an action only help with that one. */
	const specName = (r: DataRecord) =>
		(textOf(r.node, 'specname') || matrixActionName(r.name)).toLowerCase();
	const actionSpecs = new Set(records.map(specName));

	const runs = (program: string) => !!persona?.running?.includes(program);

	/** Dice that improvements give to one action. */
	const bonusFor = (name: string, skill?: string): number =>
		input.improvements
			.filter((i) => i.enabled !== false)
			.reduce((n, i) => {
				if (i.type === 'ActionDicePool' && matrixActionName(i.improvedName) === name)
					// CHUMMER: Codeslinger's bonus has no value in the data, so Chummer saves it as 0. It is
					// the only one without; the quality gives 2 dice (SR5 p. 72).
					return n + (i.value || 2);
				// Bonuses to a skill under the condition that it is used for this action.
				if (
					i.type === 'Skill' &&
					!i.addToRating &&
					i.improvedName === skill &&
					i.condition === name
				)
					return n + i.value;
				return n;
			}, 0);

	/** An attribute of the persona that limits an action, or why there is none. */
	const icon = (a: MatrixAttribute): number | string => {
		if (!persona) return NO_PERSONA;
		return persona[a] > 0 ? persona[a] : `${persona.name} has no ${MATRIX_ATTRIBUTE_NAMES[a]}`;
	};

	/** Add up a pool such as "{LOG} + {Cybercombat} - 4". */
	function poolOf(
		dice: string,
		name: string,
		spec: string
	): Pick<MatrixAction, 'pool' | 'parts' | 'specializations' | 'missing'> {
		const none = { pool: null, parts: [], specializations: [] };
		const terms = splitTop(dice, /^ [+-] /).map((t) => ({
			sign: t.by === '-' ? -1 : 1,
			options: choices(t.text)
		}));
		const attribute = terms.flatMap((t) => t.options).find((o) => ATTRIBUTE_TITLES[o]) ?? '';
		const parts: PoolPart[] = [];
		let specializations: MatrixAction['specializations'] = [];
		let skillName: string | undefined;
		for (const { sign, options } of terms) {
			const [first = ''] = options;
			const key = iconAttribute(first);
			if (/^\d+$/.test(first)) parts.push({ label: 'Several marks', value: sign * Number(first) });
			else if (ATTRIBUTE_TITLES[first]) {
				const value = attr(first);
				if (value <= 0) return { ...none, missing: `Needs ${ATTRIBUTE_TITLES[first]}` };
				parts.push({ label: ATTRIBUTE_TITLES[first], value });
			} else if (key) {
				// Only defenses add one. A device without the attribute still defends, with nothing added.
				if (!persona) return { ...none, missing: NO_PERSONA };
				parts.push({ label: MATRIX_ATTRIBUTE_NAMES[key], value: persona[key] });
			} else {
				const best = options
					.flatMap((o) => {
						const s = input.skill(o, attribute);
						return s ? [{ name: o, ...s }] : [];
					})
					.sort((a, b) => b.values.pool - a.values.pool)[0];
				if (!best) return none;
				const v = best.values;
				if (v.rating <= 0 && !v.canDefault)
					return { ...none, missing: `Needs the ${options.join(' or ')} skill` };
				skillName = best.name;
				parts.push(
					v.rating > 0
						? { label: best.name, value: v.rating }
						: { label: `${best.name} (defaulting)`, value: v.defaultModifier }
				);
				if (v.poolModifiers) parts.push({ label: 'Modifiers', value: v.poolModifiers });
				const specs = best.specializations.map((s) => ({
					name: s.name,
					dice: input.specializationBonus + (s.expertise ? 1 : 0)
				}));
				const own = specs.find((s) => s.name.toLowerCase() === spec);
				if (own) parts.push({ label: `Specialization: ${own.name}`, value: own.dice });
				// Only one specialization counts for a test.
				else specializations = specs.filter((s) => !actionSpecs.has(s.name.toLowerCase()));
			}
		}
		const bonus = bonusFor(name, skillName);
		if (bonus) parts.push({ label: 'Bonus for this action', value: bonus });
		// SR5 p. 251.
		if (input.technomancer && name === 'Matrix Perception')
			parts.push({ label: 'Technomancer', value: 2 });
		if (input.woundModifier) parts.push({ label: 'Wounds', value: input.woundModifier });
		if (input.sustainingPenalty)
			parts.push({ label: 'Sustaining', value: input.sustainingPenalty });
		parts.push(...penaltyParts(input.testPenalties, attribute));
		const pool = Math.max(
			0,
			parts.reduce((n, p) => n + p.value, 0)
		);
		return { pool, parts, specializations };
	}

	function limitOf(text: string): { limit?: MatrixAction['limit']; missing?: string } {
		const keys = choices(text).flatMap((c) => iconAttribute(c) ?? []);
		if (!keys.length) return {};
		const values = keys.map((k) => ({ name: MATRIX_ATTRIBUTE_NAMES[k], value: icon(k) }));
		const known = values.filter(
			(v): v is { name: string; value: number } => typeof v.value === 'number'
		);
		if (!known.length) return { missing: String(values[0]!.value) };
		return { limit: known.reduce((a, b) => (b.value > a.value ? b : a)) };
	}

	let fullDefense: MatrixPlay['fullDefense'];
	const actions: MatrixAction[] = [];
	const byName = new Map<string, MatrixAction>();
	/** Which actions each defense resists. */
	const resisted = new Map<string, string[]>();
	for (const r of records) {
		if (DEFENSE.test(r.name)) continue;
		const name = matrixActionName(r.name);
		const test = childNode(r.node, 'test');
		const raw = textOf(test, 'bonusstring') ?? '';
		let expr = textOf(test, 'dice') ?? '';
		let limitText = textOf(test, 'limit') ?? '';
		if (expr === 'Variable') {
			// Control Device: the test is the one of what the device does, or this one if it has none.
			const usual = /it is \{(.*?\})\} \[(.*?)\] v\. \{Target: (.*?\})\}/.exec(raw);
			expr = usual ? `${usual[1]} v. ${usual[3]}` : '';
			limitText = usual?.[2] ?? '';
		}
		const [dice = '', versus = ''] = expr === 'None' ? [] : expr.split(' v. ');
		const first = byName.get(name);
		if (first) {
			// More marks at once: the same test with fewer dice.
			const less = Number(/ - (\d+)$/.exec(dice)?.[1] ?? 0);
			first.marks.push({ name: `${MARKS.exec(r.name)?.[1] ?? r.name} marks`, dice: -less });
			continue;
		}
		const pool = dice
			? poolOf(dice, name, specName(r))
			: { pool: null, parts: [], specializations: [] };
		const { limit: baseLimit, missing: noLimit } = limitOf(limitText);
		const helper = LIMIT_PROGRAMS[name];
		const helped = baseLimit && helper && runs(helper);
		const limit = helped ? { ...baseLimit, value: baseLimit.value + 2 } : baseLimit;
		const missing = noLimit ?? pool.missing;
		const defense = /^\{Action: (.*)\}$/.exec(versus)?.[1];
		if (defense) resisted.set(defense, [...(resisted.get(defense) ?? []), name]);
		const threshold = /^\{Threshold: (\d+)\}$/.exec(versus)?.[1];
		// "v. 6" and "v. 2 * Rating" are dice rolled against the character.
		const opposed = threshold
			? undefined
			: words(versus) +
				(/^[\d*]|Rating\}$/.test(versus) && textOf(r.node, 'type') !== 'Extended' ? ' dice' : '');
		const limitWords = words(limitText);
		const cost = Number(textOf(r.node, 'initiativecost') ?? 0);
		// Full Matrix Defense: dice for the defense tests in place of a test of its own.
		const boost = childNode(childNode(r.node, 'boosts'), 'boost');
		const extra = /^\{(\w+)\}$/.exec(textOf(boost, 'dicebonus') ?? '')?.[1];
		if (extra) fullDefense = { dice: attr(extra), initiativeCost: cost };
		const about =
			words(raw) ||
			(extra
				? `Adds ${words(`{${extra}}`)} to Matrix defense for the rest of the Combat Turn.`
				: '');
		const text = [about, helped ? `${helper} adds 2 to the limit.` : ''].filter(Boolean).join(' ');
		const action: MatrixAction = {
			id: r.id || r.name,
			name,
			type: textOf(r.node, 'type') ?? '',
			...(cost ? { initiativeCost: cost } : {}),
			...pool,
			...(missing ? { pool: null, parts: [], missing } : {}),
			marks: [],
			...(limit ? { limit } : {}),
			...(threshold ? { threshold: Number(threshold) } : {}),
			test: dice
				? words(dice) +
					(limitWords ? ` [${limitWords}]` : '') +
					(threshold ? ` (${threshold})` : opposed ? ` v. ${opposed}` : '')
				: '',
			...(opposed ? { opposed } : {}),
			overwatch: !!opposed && /\{Icon: (Attack|Sleaze)\}/.test(limitText),
			...(text ? { text } : {}),
			source: r.source,
			page: r.page
		};
		byName.set(name, action);
		actions.push(action);
	}

	const defenses = [...resisted].flatMap(([name, against]): MatrixDefense[] => {
		// The data has no record for a few that its actions name, such as INT Sleaze Defense.
		const [, a, i] = DEFENSE.exec(name) ?? [];
		const record = records.find((r) => r.name === name);
		const dice = textOf(childNode(record?.node, 'test'), 'dice') ?? (a && `{${a}} + {Icon: ${i}}`);
		if (!dice) return [];
		const { pool, parts, missing } = poolOf(dice, name, '');
		const defense = {
			...{ id: record?.id ?? name, name: words(dice), pool, parts, against },
			...(missing ? { missing } : {})
		};
		if (pool === null || !against.includes(TRACE) || !runs('Sneak')) return [defense];
		// Sneak only helps against being traced (SR5 p. 246).
		const sneak = parts.reduce((n, p) => n + p.value, 0) + 2;
		return [
			{ ...defense, against: against.filter((a) => a !== TRACE) },
			{
				id: `${defense.id}-sneak`,
				name: `${defense.name} with Sneak`,
				pool: Math.max(0, sneak),
				parts: [...parts, { label: 'Sneak', value: 2 }],
				against: [TRACE]
			}
		].filter((d) => d.against.length);
	});
	const resist: MatrixPlay['resist'] = [];
	if (persona) {
		const firewall = { label: 'Firewall', value: persona.firewall };
		const rating = { label: 'Device Rating', value: persona.deviceRating };
		const program = (label: string, value: number): PoolPart[] =>
			runs(label) ? [{ label, value }] : [];
		const add = (id: string, name: string, note: string, parts: PoolPart[]) =>
			resist.push({ id, name, note, parts, pool: parts.reduce((n, p) => n + p.value, 0) });
		// SR5 p. 228 and 245.
		const matrix = [rating, firewall, ...program('Armor', 2), ...program('Shell', 1)];
		add(
			'matrix-damage',
			'Matrix damage',
			persona.name === 'Living Persona'
				? 'What is left is Stun damage to you.'
				: 'What is left goes on the Matrix condition monitor of the device.',
			matrix
		);
		if (runs('Defuse'))
			add('data-bomb', 'Data Bomb', 'What is left is Matrix damage.', [
				...matrix,
				...program('Defuse', 4)
			]);
		// SR5 p. 229, and the echo NeuroFilter (p. 258).
		const filters = (input.echoes ?? []).filter((e) => e === 'NeuroFilter').length;
		add(
			'biofeedback',
			'Biofeedback damage',
			'Only in VR. What is left is Stun damage in cold sim and Physical damage in hot sim.',
			[
				{ label: ATTRIBUTE_TITLES.WIL!, value: attr('WIL') },
				firewall,
				...program('Biofeedback Filter', 2),
				...program('Shell', 1),
				...(filters ? [{ label: 'NeuroFilter', value: filters }] : [])
			]
		);
	}
	const byTitle = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
	return {
		...(persona
			? {
					persona: {
						id: persona.id,
						name: persona.name,
						chosen: persona.active || persona.homeNode
					}
				}
			: {}),
		actions: actions.sort(byTitle),
		defenses: defenses.sort(byTitle),
		resist,
		// SR5 p. 245.
		...(runs('Signal Scrub') ? { noiseReduction: { label: 'Signal Scrub', value: 2 } } : {}),
		...(fullDefense ? { fullDefense } : {})
	};
}
