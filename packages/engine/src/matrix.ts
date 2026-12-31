// SPDX-License-Identifier: GPL-3.0-or-later
// Matrix devices: commlinks, cyberdecks, RCCs and the living persona.
import { evaluate, needsEvaluation, processFixedValues } from '@chummer/expr';
import { textOf, type XmlNodeJson } from '@chummer/data';
import type { Character, Gear } from './character.ts';
import { divAwayFromZero } from './derived.ts';
import { closeParts, type Formula, type Namer, type PoolPart } from './formulas.ts';
import type { Improvement } from './improvement.ts';
import type { ImprovementType } from './improvement-types.ts';

export const MATRIX_ATTRIBUTES = ['attack', 'sleaze', 'dataProcessing', 'firewall'] as const;
export type MatrixAttribute = (typeof MATRIX_ATTRIBUTES)[number];

/** Chummer's names for the four attributes, as GetMatrixAttributeString takes them. */
export const MATRIX_ATTRIBUTE_NAMES: Record<MatrixAttribute, string> = {
	attack: 'Attack',
	sleaze: 'Sleaze',
	dataProcessing: 'Data Processing',
	firewall: 'Firewall'
};
const XML_FIELD: Record<MatrixAttribute, string> = {
	attack: 'attack',
	sleaze: 'sleaze',
	dataProcessing: 'dataprocessing',
	firewall: 'firewall'
};

export class MatrixError extends Error {}

export type MatrixCommand =
	/** Swap two attributes of a cyberdeck (or any device with an attribute array). */
	| { type: 'swapMatrixAttributes'; id: string; a: MatrixAttribute; b: MatrixAttribute }
	/** The Overclocker quality's +1 to one attribute, or none. */
	| { type: 'setOverclocked'; id: string; attribute?: MatrixAttribute }
	/** The commlink or deck that counts for matrix initiative. */
	| { type: 'setActiveCommlink'; id: string; active: boolean }
	/** An A.I.'s home node. */
	| { type: 'setHomeNode'; id: string; home: boolean }
	| { type: 'setMatrixDamage'; id: string; filled: number };

/** The values of a device that can have a formula. */
export type MatrixFormulaKey = MatrixAttribute | 'deviceRating' | 'programLimit' | 'matrixCM';

export interface MatrixDevice {
	id: string;
	name: string;
	category: string;
	deviceRating: number;
	attack: number;
	sleaze: number;
	dataProcessing: number;
	firewall: number;
	programLimit: number;
	/** Equipped programs on the device. */
	programs: number;
	/** What runs on it: equipped programs, an A.I.'s own, and those that echoes stand in for. */
	running: string[];
	matrixCM: number;
	matrixCMFilled: number;
	/** Cyberdecks: the attributes can be swapped. */
	canSwap: boolean;
	overclocked?: MatrixAttribute;
	active: boolean;
	homeNode: boolean;
	commlink: boolean;
	/** How the values add up, for those that are not simply as listed for the device. */
	formulas: Partial<Record<MatrixFormulaKey, Formula[]>>;
}

export interface MatrixInput {
	node: (g: Gear) => XmlNodeJson | undefined;
	attr: (name: string) => number;
	improvements: readonly Improvement[];
	/** Names what changes a living persona, for the formulas. */
	nameOf?: Namer;
}

/** Port of Gear.cs: IsProgram. */
export function isProgram(category: string | undefined): boolean {
	const c = (category ?? '').toLowerCase();
	return (
		c.endsWith('programs') ||
		c.endsWith('apps') ||
		c.startsWith('autosofts') ||
		c.startsWith('software') ||
		c.startsWith('skillsofts')
	);
}

/** Port of Gear.cs: IsCommlink: it can form a persona, or a child lets its parent do so. */
export function isCommlink(g: Gear, input: Pick<MatrixInput, 'node'>): boolean {
	if ((textOf(input.node(g), 'canformpersona') ?? '').includes('Self')) return true;
	return g.children.some((c) => (textOf(input.node(c), 'canformpersona') ?? '').includes('Parent'));
}

/** Port of Gear.cs: the constructor's attribute array split, plus any swaps the player made. */
export function attributeStrings(
	g: Gear,
	node: XmlNodeJson | undefined
): Record<MatrixAttribute, string> {
	if (g.matrixAttributes) return g.matrixAttributes;
	const array = textOf(node, 'attributearray');
	if (array) {
		const parts = array.split(',');
		return {
			attack: parts[0] ?? '',
			sleaze: parts[1] ?? '',
			dataProcessing: parts[2] ?? '',
			firewall: parts[3] ?? ''
		};
	}
	return {
		attack: textOf(node, 'attack') ?? '',
		sleaze: textOf(node, 'sleaze') ?? '',
		dataProcessing: textOf(node, 'dataprocessing') ?? '',
		firewall: textOf(node, 'firewall') ?? ''
	};
}

/** Port of Gear.cs: ProcessRatingString: fill Rating and {ATTR}, then evaluate. */
function evalInt(text: string, rating: number, input: MatrixInput): number {
	const filled = processFixedValues(text, rating)
		.replace(/\{Rating\}/g, String(rating))
		.replace(/\bRating\b/g, String(rating))
		.replace(/\{(\w+)\}/g, (_, a: string) => String(input.attr(a)));
	try {
		const v = needsEvaluation(filled) ? evaluate(filled) : Number(filled);
		return Number.isFinite(v) ? Math.trunc(v) : 0;
	} catch {
		return 0;
	}
}

const LIVING_PERSONA: Record<string, ImprovementType> = {
	'Device Rating': 'LivingPersonaDeviceRating',
	'Program Limit': 'LivingPersonaProgramLimit',
	Attack: 'LivingPersonaAttack',
	Sleaze: 'LivingPersonaSleaze',
	'Data Processing': 'LivingPersonaDataProcessing',
	Firewall: 'LivingPersonaFirewall'
};

const livingPersonaImprovements = (type: ImprovementType, input: MatrixInput) =>
	input.improvements.filter((i) => i.type === type && i.enabled !== false);

const livingPersonaExtra = (type: ImprovementType, input: MatrixInput): string =>
	livingPersonaImprovements(type, input)
		.map((i) => i.improvedName)
		.join('');

function attributeString(g: Gear, name: string, input: MatrixInput): string {
	const node = input.node(g);
	const attrs = attributeStrings(g, node);
	const key = MATRIX_ATTRIBUTES.find((k) => MATRIX_ATTRIBUTE_NAMES[k] === name);
	if (key) return attrs[key];
	if (name.startsWith('Mod ')) {
		const mod = MATRIX_ATTRIBUTES.find((k) => MATRIX_ATTRIBUTE_NAMES[k] === name.slice(4));
		return mod ? (textOf(node, 'mod' + XML_FIELD[mod]) ?? '') : '';
	}
	if (name === 'Device Rating') return textOf(node, 'devicerating') ?? '';
	if (name === 'Program Limit') return textOf(node, 'programs') ?? '';
	return '';
}

/** Port of Gear.cs: GetBaseMatrixAttribute. */
export function baseMatrixAttribute(g: Gear, name: string, input: MatrixInput): number {
	let expr = attributeString(g, name, input);
	if (!expr) {
		const dr = attributeString(g, 'Device Rating', input);
		switch (name) {
			case 'Device Rating':
				expr = isCommlink(g, input) ? '2' : '0';
				break;
			case 'Program Limit':
				expr = isCommlink(g, input) ? dr || '2' : '0';
				break;
			case 'Data Processing':
			case 'Firewall':
				expr = dr || '0';
				break;
			default:
				expr = '0';
		}
	}
	if (g.name === 'Living Persona' && LIVING_PERSONA[name])
		expr += livingPersonaExtra(LIVING_PERSONA[name], input);
	return expr ? evalInt(expr, g.rating, input) : 0;
}

/** Port of Gear.cs: GetBonusMatrixAttribute: the Overclocker's +1 and equipped children's mods. */
export function bonusMatrixAttribute(g: Gear, name: string, input: MatrixInput): number {
	const overclocked = g.overclocked ? MATRIX_ATTRIBUTE_NAMES[g.overclocked as MatrixAttribute] : '';
	let total = overclocked === name ? 1 : 0;
	const mod = name.startsWith('Mod ') ? name : 'Mod ' + name;
	for (const c of g.children) if (c.equipped) total += totalMatrixAttribute(c, mod, input);
	return total;
}

/** Port of IHasMatrixAttributes.cs: GetTotalMatrixAttribute. */
export function totalMatrixAttribute(g: Gear, name: string, input: MatrixInput): number {
	return baseMatrixAttribute(g, name, input) + bonusMatrixAttribute(g, name, input);
}

/** Port of Gear.cs: TotalBonusMatrixBoxes. */
function bonusMatrixBoxes(g: Gear, input: MatrixInput): number {
	let total = evalInt(textOf(input.node(g), 'matrixcmbonus') ?? '0', g.rating, input);
	if (g.name === 'Living Persona') {
		const extra = livingPersonaExtra('LivingPersonaMatrixCM', input);
		if (extra) total += evalInt(extra, g.rating, input);
	}
	for (const c of g.children) if (c.equipped) total += bonusMatrixBoxes(c, input);
	return total;
}

/** Port of Gear.cs: MatrixCM: 8 + half the device rating, rounded up, + bonus boxes. */
export function matrixConditionMonitor(g: Gear, input: MatrixInput): number {
	return (
		8 +
		divAwayFromZero(totalMatrixAttribute(g, 'Device Rating', input), 2) +
		bonusMatrixBoxes(g, input)
	);
}

const AS_LISTED = 'As listed';

/** The lines of totalMatrixAttribute. */
function attributeFormula(g: Gear, name: string, input: MatrixInput): Formula {
	const total = totalMatrixAttribute(g, name, input);
	const parts: PoolPart[] = [];
	const add = (label: string, value: number) => {
		if (value) parts.push({ label, value });
	};
	const persona = g.name === 'Living Persona' ? LIVING_PERSONA[name] : undefined;
	const extras = persona ? livingPersonaImprovements(persona, input) : [];
	const values = extras.map((i) => evalInt(i.improvedName, g.rating, input));
	const own = attributeString(g, name, input);
	const rating = attributeString(g, 'Device Rating', input);
	const label = own
		? // "{CHA}" of a living persona.
			(/^\{(\w+)\}$/.exec(own)?.[1] ?? AS_LISTED)
		: name === 'Device Rating' || !rating
			? 'Without a rating of its own'
			: 'Device rating as listed';
	add(label, baseMatrixAttribute(g, name, input) - values.reduce((n, v) => n + v, 0));
	extras.forEach((i, n) => add(input.nameOf?.(i) ?? 'Improvement', values[n]!));
	if (g.overclocked && MATRIX_ATTRIBUTE_NAMES[g.overclocked as MatrixAttribute] === name)
		add('Overclocked', 1);
	for (const c of g.children)
		if (c.equipped) add(c.name, totalMatrixAttribute(c, 'Mod ' + name, input));
	return { parts: closeParts(parts, total, 'Other'), total };
}

/** The lines of matrixConditionMonitor. */
function monitorFormula(g: Gear, input: MatrixInput): Formula {
	const total = matrixConditionMonitor(g, input);
	const rating = totalMatrixAttribute(g, 'Device Rating', input);
	const parts: PoolPart[] = [
		{ label: 'Every device', value: 8 },
		{ label: `Device rating ${rating} ÷ 2, rounded up`, value: divAwayFromZero(rating, 2) },
		...g.children
			.filter((c) => c.equipped)
			.map((c) => ({ label: c.name, value: bonusMatrixBoxes(c, input) }))
	];
	// What the device itself adds.
	return {
		parts: closeParts(
			parts.filter((p) => p.value),
			total,
			g.name
		),
		total
	};
}

function deviceFormulas(g: Gear, input: MatrixInput): MatrixDevice['formulas'] {
	const out: MatrixDevice['formulas'] = { matrixCM: [monitorFormula(g, input)] };
	const keep = (key: MatrixFormulaKey, name: string) => {
		const f = attributeFormula(g, name, input);
		if (f.parts.length > 1 || f.parts.some((p) => p.label !== AS_LISTED)) out[key] = [f];
	};
	keep('deviceRating', 'Device Rating');
	keep('programLimit', 'Program Limit');
	for (const a of MATRIX_ATTRIBUTES) keep(a, MATRIX_ATTRIBUTE_NAMES[a]);
	return out;
}

/** The programs that raise an attribute by 1 while they run (SR5 p. 245 and 246). */
const ATTRIBUTE_PROGRAMS: Record<MatrixAttribute, string> = {
	attack: 'Decryption',
	sleaze: 'Stealth',
	dataProcessing: 'Toolbox',
	firewall: 'Encryption'
};

/** What Virtual Machine adds to the program limit (SR5 p. 245). */
const VIRTUAL_MACHINE = 2;

/**
 * The names of the programs that run on a device. CHUMMER: Chummer counts programs but knows none of
 * their effects, so what they do here is from the core rulebook.
 */
export function runningPrograms(doc: Character, g: Gear, input: Pick<MatrixInput, 'node'>) {
	const own = g.children
		.filter((c) => c.equipped && isProgram(c.category ?? textOf(input.node(c), 'category')))
		.map((c) => c.name);
	const ai = doc.ai && (g.homeNode || g.activeCommlink) ? doc.aiPrograms.map((p) => p.name) : [];
	// The echo Resonance [Program] (SR5 p. 258).
	const echoes =
		g.name === 'Living Persona'
			? doc.metamagics.flatMap((m) => (m.kind === 'Echo' && m.extra ? [m.extra] : []))
			: [];
	return [...new Set([...own, ...ai, ...echoes])];
}

/** Add what the running programs do to the device's own numbers. */
function applyPrograms(device: MatrixDevice): MatrixDevice {
	const add = (key: MatrixAttribute | 'programLimit', program: string, value: number) => {
		if (!device.running.includes(program)) return;
		const before = device[key];
		// A commlink has no Attack or Sleaze to raise.
		if (before <= 0) return;
		device[key] = before + value;
		const parts = device.formulas[key]?.[0]?.parts ?? [{ label: AS_LISTED, value: before }];
		device.formulas[key] = [
			{ parts: [...parts, { label: program, value }], total: before + value }
		];
	};
	for (const a of MATRIX_ATTRIBUTES) add(a, ATTRIBUTE_PROGRAMS[a], 1);
	add('programLimit', 'Virtual Machine', VIRTUAL_MACHINE);
	return device;
}

const DEVICE_CATEGORIES = new Set([
	'Commlinks',
	'Commlink',
	'Cyberdecks',
	'Cyberterminals',
	'Rigger Command Consoles'
]);

/**
 * Gear worth listing as a matrix device: commlinks, decks, RCCs and anything that can form a
 * persona or has an attribute array. CHUMMER: Chummer shows matrix attributes for any gear with a
 * device rating (tags, sensors); this list keeps to the devices a character acts through.
 */
export function isMatrixDevice(g: Gear, input: Pick<MatrixInput, 'node'>): boolean {
	const node = input.node(g);
	return (
		DEVICE_CATEGORIES.has(g.category ?? textOf(node, 'category') ?? '') ||
		isCommlink(g, input) ||
		textOf(node, 'attributearray') !== undefined
	);
}

function walk(list: readonly Gear[], fn: (g: Gear) => void) {
	for (const g of list) {
		fn(g);
		walk(g.children, fn);
	}
}

/** Every matrix device in the character's gear, nested gear included. */
export function matrixDevices(doc: Character, input: MatrixInput): MatrixDevice[] {
	const out: MatrixDevice[] = [];
	walk(doc.gear, (g) => {
		if (!isMatrixDevice(g, input)) return;
		const node = input.node(g);
		const total = (n: string) => totalMatrixAttribute(g, n, input);
		const matrixCM = matrixConditionMonitor(g, input);
		out.push(
			applyPrograms({
				id: g.id,
				name: g.name,
				category: g.category ?? textOf(node, 'category') ?? '',
				deviceRating: total('Device Rating'),
				attack: total('Attack'),
				sleaze: total('Sleaze'),
				dataProcessing: total('Data Processing'),
				firewall: total('Firewall'),
				programLimit: total('Program Limit'),
				programs: g.children.filter(
					(c) => c.equipped && isProgram(c.category ?? textOf(input.node(c), 'category'))
				).length,
				running: runningPrograms(doc, g, input),
				matrixCM,
				matrixCMFilled: Math.min(g.matrixCMFilled ?? 0, matrixCM),
				canSwap: !!textOf(node, 'attributearray'),
				...(g.overclocked ? { overclocked: g.overclocked as MatrixAttribute } : {}),
				active: !!g.activeCommlink,
				homeNode: !!g.homeNode,
				commlink: isCommlink(g, input),
				formulas: deviceFormulas(g, input)
			})
		);
	});
	return out;
}

function findGear(list: Gear[], id: string): Gear | undefined {
	for (const g of list) {
		if (g.id === id) return g;
		const inner = findGear(g.children, id);
		if (inner) return inner;
	}
	return undefined;
}

const attribute = (v: unknown, what: string): MatrixAttribute => {
	if (!MATRIX_ATTRIBUTES.includes(v as MatrixAttribute))
		throw new MatrixError(`${what} is not a matrix attribute.`);
	return v as MatrixAttribute;
};

export interface MatrixCommandContext {
	node: (g: Gear) => XmlNodeJson | undefined;
	/** The character has the Overclocker quality. */
	overclocker: boolean;
}

/** Apply a matrix command. Port of the cyberdeck and commlink controls on Chummer's gear tab. */
export function applyMatrixCommand(doc: Character, cmd: MatrixCommand, ctx: MatrixCommandContext) {
	const g = findGear(doc.gear, cmd.id);
	if (!g) throw new MatrixError('Unknown device.');
	switch (cmd.type) {
		case 'swapMatrixAttributes': {
			// Port of IHasMatrixAttributes.cs: ProcessMatrixAttributeComboBoxChange.
			if (!textOf(ctx.node(g), 'attributearray'))
				throw new MatrixError(`${g.name}'s attributes can't be swapped.`);
			const a = attribute(cmd.a, 'The first attribute');
			const b = attribute(cmd.b, 'The second attribute');
			const attrs = { ...attributeStrings(g, ctx.node(g)) };
			[attrs[a], attrs[b]] = [attrs[b], attrs[a]];
			g.matrixAttributes = attrs;
			return;
		}
		case 'setOverclocked':
			if (cmd.attribute === undefined) {
				delete g.overclocked;
				return;
			}
			if (!ctx.overclocker) throw new MatrixError('Overclocking needs the Overclocker quality.');
			if (!isMatrixDevice(g, ctx)) throw new MatrixError(`${g.name} is not a matrix device.`);
			g.overclocked = attribute(cmd.attribute, 'Overclocked');
			return;
		case 'setActiveCommlink':
			// Port of IHasMatrixAttributes.cs: SetActiveCommlink: one device at a time.
			if (cmd.active && !isCommlink(g, ctx))
				throw new MatrixError(`${g.name} is not a commlink or deck.`);
			walk(doc.gear, (x) => {
				if (x.activeCommlink) x.activeCommlink = false;
			});
			g.activeCommlink = !!cmd.active;
			return;
		case 'setHomeNode':
			if (cmd.home && !doc.ai) throw new MatrixError('Only an A.I. has a home node.');
			walk(doc.gear, (x) => {
				if (x.homeNode) x.homeNode = false;
			});
			g.homeNode = !!cmd.home;
			return;
		case 'setMatrixDamage': {
			const n = Number(cmd.filled);
			if (!Number.isInteger(n) || n < 0 || n > 99)
				throw new MatrixError('Matrix damage must be a whole number from 0.');
			g.matrixCMFilled = n;
			return;
		}
	}
}
