// SPDX-License-Identifier: GPL-3.0-or-later
// Vehicle and drone stats with their modifications, condition monitors and autosofts.
import { evaluate, needsEvaluation, processFixedValues, standardRound } from '@chummer/expr';
import { childNode, textOf, type XmlNodeJson } from '@chummer/data';
import { divAwayFromZero } from './derived.ts';
import { closeParts, type Formula, type PoolPart } from './formulas.ts';
import { isProgram } from './matrix.ts';

export interface VehicleModInput {
	name: string;
	rating: number;
	equipped: boolean;
	includedInParent: boolean;
	wirelessOn?: boolean;
	node: XmlNodeJson | undefined;
}

export interface VehicleStatsInput {
	category: string;
	node: XmlNodeJson | undefined;
	mods: readonly VehicleModInput[];
	/** Gear in the vehicle: autosofts, sensors and the like. */
	gear: readonly { name: string; category?: string; rating: number; extra?: string }[];
	physicalCMFilled: number;
	matrixCMFilled: number;
}

/** The values of a vehicle that can have a formula. */
export type VehicleFormulaKey =
	| ('handling' | 'speed' | 'accel' | 'body' | 'armor' | 'pilot' | 'sensor' | 'seats')
	| ('deviceRating' | 'physicalCM' | 'matrixCM');

export interface VehicleStats {
	handling: string;
	speed: string;
	accel: string;
	body: number;
	armor: number;
	pilot: number;
	sensor: number;
	seats: number;
	deviceRating: number;
	drone: boolean;
	physicalCM: number;
	physicalCMFilled: number;
	matrixCM: number;
	matrixCMFilled: number;
	/** Autosofts and other programs loaded in the vehicle, each with Pilot + rating. */
	autosofts: { name: string; rating: number; pool: number }[];
	/** How the values add up, for those that are not simply as listed for the vehicle. */
	formulas: Partial<Record<VehicleFormulaKey, Formula[]>>;
}

/**
 * Port of Vehicle.cs: ParseBonus. A plain number counts in both passes; otherwise a signed
 * expression is a bonus and an unsigned one replaces the stat, with the stat's name standing for
 * its current value.
 */
export function parseVehicleBonus(
	text: string | undefined,
	rating: number,
	total: number,
	name: string,
	bonus = true
): number {
	if (!text) return 0;
	const trimmed = text.trim();
	if (trimmed !== '' && Number.isFinite(Number(trimmed))) return standardRound(Number(trimmed));
	const signed = trimmed.startsWith('+') || trimmed.startsWith('-');
	if (signed !== bonus) return 0;
	const value = String(total);
	const filled = processFixedValues(
		trimmed.split(`{${name}}`).join(value).split(name).join(value),
		rating
	)
		.replace(/\{Rating\}/g, String(rating))
		.replace(/\bRating\b/g, String(rating));
	try {
		const v = needsEvaluation(filled) ? evaluate(filled) : Number(filled);
		return Number.isFinite(v) ? standardRound(v) : 0;
	} catch {
		return 0;
	}
}

const active = (mods: readonly VehicleModInput[]) =>
	mods.filter((m) => !m.includedInParent && m.equipped);
const bonusNode = (m: VehicleModInput) => childNode(m.node, 'bonus');
const wirelessNode = (m: VehicleModInput) => childNode(m.node, 'wirelessbonus');
/** The line for a stat as the vehicle's record has it. */
const AS_LISTED = 'As listed';
/** The wireless bonus's field when the mod is wireless and has one, else the bonus's. */
const eitherField = (m: VehicleModInput, field: string) =>
	(m.wirelessOn ? textOf(wirelessNode(m), field) : undefined) ?? textOf(bonusNode(m), field);

/**
 * The pattern most of Vehicle.cs's GetTotal* methods follow: replacing values raise the base
 * (never lower it), then every signed bonus is added on top. `parts` collects the lines.
 */
function stat(
	mods: readonly VehicleModInput[],
	field: string,
	name: string,
	base: number,
	opts: { replaceFromEither: boolean },
	parts: PoolPart[] = []
): number {
	let replaced = base;
	let from = AS_LISTED;
	const raise = (m: VehicleModInput, value: number) => {
		if (value > replaced) [replaced, from] = [value, m.name];
	};
	for (const m of active(mods)) {
		if (opts.replaceFromEither) {
			const t = eitherField(m, field);
			if (t) raise(m, parseVehicleBonus(t, m.rating, base, name, false));
		} else {
			for (const node of [bonusNode(m), m.wirelessOn ? wirelessNode(m) : undefined]) {
				const t = textOf(node, field);
				if (t) raise(m, parseVehicleBonus(t, m.rating, replaced, name, false));
			}
		}
	}
	parts.push({ label: from, value: replaced });
	return replaced + bonuses(mods, field, name, replaced, parts);
}

/** Every signed bonus to a stat, one line for each mod that has one. */
function bonuses(
	mods: readonly VehicleModInput[],
	field: string,
	name: string,
	total: number,
	parts: PoolPart[]
): number {
	let sum = 0;
	for (const m of active(mods)) {
		let bonus = parseVehicleBonus(textOf(bonusNode(m), field), m.rating, total, name);
		if (m.wirelessOn)
			bonus += parseVehicleBonus(textOf(wirelessNode(m), field), m.rating, total, name);
		if (bonus) parts.push({ label: m.name, value: bonus });
		sum += bonus;
	}
	return sum;
}

/** Split "4/3" into on-road and off-road values, as Vehicle.cs: Create does. */
function onOff(text: string | undefined): [number, number] {
	const [on, off] = (text ?? '0').split('/');
	const a = Number(on) || 0;
	return [a, off === undefined ? a : Number(off) || 0];
}

function pair(base: [number, number], on: number, off: number): string {
	return base[0] !== base[1] || on !== off ? `${on}/${off}` : String(on);
}

/** Port of Vehicle.cs: TotalBody, TotalArmor, TotalHandling, TotalSpeed, TotalAccel and so on. */
export function vehicleStats(input: VehicleStatsInput): VehicleStats {
	const { mods, node } = input;
	const num = (k: string) => Number(textOf(node, k) ?? 0) || 0;
	const drone = input.category.includes('Drone');
	const formulas: VehicleStats['formulas'] = {};
	/** Keeps a formula, unless it only repeats the vehicle's record. */
	const explain = (key: VehicleFormulaKey, ...list: Formula[]) => {
		if (list.some((f) => f.parts.length > 1 || f.parts.some((p) => p.label !== AS_LISTED)))
			formulas[key] = list;
	};

	// Port of GetTotalBody: base Body plus every bonus (no replacing values).
	const baseBody = num('body');
	const bodyParts: PoolPart[] = [{ label: AS_LISTED, value: baseBody }];
	const body = baseBody + bonuses(mods, 'body', 'Body', baseBody, bodyParts);
	explain('body', { parts: bodyParts, total: body });

	// Port of MaxArmor (Rigger 5 p159: Body + starting Armor) and GetTotalArmor.
	// CHUMMER: the optional drone armor multiplier and drone mod rules aren't modelled.
	const baseArmor = num('armor');
	const maxArmor = Math.max(baseBody + baseArmor, 1);
	const armorParts: PoolPart[] = [];
	const armor = Math.min(
		maxArmor,
		stat(mods, 'armor', 'Armor', baseArmor, { replaceFromEither: false }, armorParts)
	);
	explain('armor', {
		parts: closeParts(armorParts, armor, 'At most the listed Body + Armor'),
		total: armor
	});

	// Port of GetPilot: only replacing values, the highest wins.
	const basePilot = num('pilot');
	let pilot = basePilot;
	let pilotFrom = AS_LISTED;
	for (const m of active(mods)) {
		const value = parseVehicleBonus(eitherField(m, 'pilot'), m.rating, basePilot, 'Pilot', false);
		if (value > pilot) [pilot, pilotFrom] = [value, m.name];
	}
	explain('pilot', { parts: [{ label: pilotFrom, value: pilot }], total: pilot });

	const simple = (key: 'sensor' | 'seats', name: string, replaceFromEither: boolean) => {
		const parts: PoolPart[] = [];
		const total = stat(mods, key, name, num(key), { replaceFromEither }, parts);
		explain(key, { parts, total });
		return total;
	};
	const sensor = simple('sensor', 'Sensor', false);
	const seats = simple('seats', 'Seats', true);

	// Port of GetTotalHandling, GetTotalSpeed and GetTotalAccel, with the armor penalty that only
	// bites when armor outweighs three times the body.
	const penalty = Math.max(Math.trunc((Math.min(baseArmor, maxArmor) - body * 3) / 3), 0);
	const moving = (field: 'handling' | 'speed' | 'accel', name: string) => {
		const base = onOff(textOf(node, field));
		const off = 'offroad' + field;
		const offName = 'Offroad' + name;
		// CHUMMER: Chummer works some bonuses out against the other road's value; no mod in the
		// data refers to its own stat, so each bonus uses its own here.
		const road = (f: string, n: string, listed: number): Formula & { total: number } => {
			const parts: PoolPart[] = [];
			const total = stat(mods, f, n, listed, { replaceFromEither: true }, parts) - penalty;
			return { parts: closeParts(parts, total, 'Armor too heavy for the Body'), total };
		};
		const on = road(field, name, base[0]);
		const offroad = road(off, offName, base[1]);
		const text = pair(base, on.total, offroad.total);
		if (text.includes('/'))
			explain(field, { label: 'On road', ...on }, { label: 'Off road', ...offroad });
		else explain(field, on);
		return text;
	};

	// Port of BasePhysicalBoxes (Rigger 5 p145) and PhysicalCM.
	const baseBoxes = drone ? (input.category === 'Drones: Anthro' ? 8 : 6) : 12;
	const boxParts: PoolPart[] = [
		{ label: drone ? 'Every drone of its kind' : 'Every vehicle', value: baseBoxes },
		{ label: `Body ${body} ÷ 2, rounded up`, value: divAwayFromZero(body, 2) },
		...active(mods)
			.map((m) => ({
				label: m.name,
				value: Number(textOf(m.node, 'conditionmonitor')) || 0
			}))
			.filter((p) => p.value)
	];
	const physicalCM = boxParts.reduce((n, p) => n + p.value, 0);
	explain('physicalCM', { parts: boxParts, total: physicalCM });

	// Port of Vehicle.cs: GetBaseMatrixAttribute: the device rating defaults to Pilot.
	const dr = textOf(node, 'devicerating');
	const ownRating = dr !== undefined && Number.isFinite(Number(dr));
	const deviceRating = ownRating ? Number(dr) : pilot;
	explain('deviceRating', {
		parts: [{ label: ownRating ? AS_LISTED : 'Pilot', value: deviceRating }],
		total: deviceRating
	});
	const matrixCM = 8 + divAwayFromZero(deviceRating, 2);
	explain('matrixCM', {
		parts: [
			{ label: 'Every device', value: 8 },
			{ label: `Device rating ${deviceRating} ÷ 2, rounded up`, value: matrixCM - 8 }
		],
		total: matrixCM
	});

	return {
		handling: moving('handling', 'Handling'),
		speed: moving('speed', 'Speed'),
		accel: moving('accel', 'Accel'),
		body,
		armor,
		pilot,
		sensor,
		seats,
		deviceRating,
		drone,
		physicalCM,
		physicalCMFilled: Math.min(input.physicalCMFilled, physicalCM),
		matrixCM,
		matrixCMFilled: Math.min(input.matrixCMFilled, matrixCM),
		// CHUMMER: Chummer lists autosofts without pools; Pilot + rating is the SR5 drone test.
		autosofts: input.gear
			.filter((g) => isProgram(g.category))
			.map((g) => ({
				name: g.extra ? `${g.name} (${g.extra})` : g.name,
				rating: g.rating,
				pool: pilot + g.rating
			})),
		formulas
	};
}
