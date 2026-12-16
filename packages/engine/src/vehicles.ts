// SPDX-License-Identifier: GPL-3.0-or-later
// Vehicle and drone stats with their modifications, condition monitors and autosofts.
import { evaluate, needsEvaluation, processFixedValues } from '@chummer/expr';
import { childNode, textOf, type XmlNodeJson } from '@chummer/data';
import { divAwayFromZero } from './derived.ts';
import { roundAwayFromZero } from './essence.ts';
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
	if (trimmed !== '' && Number.isFinite(Number(trimmed)))
		return roundAwayFromZero(Number(trimmed), 0);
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
		return Number.isFinite(v) ? Math.trunc(roundAwayFromZero(v, 0)) : 0;
	} catch {
		return 0;
	}
}

const active = (mods: readonly VehicleModInput[]) =>
	mods.filter((m) => !m.includedInParent && m.equipped);
const bonusNode = (m: VehicleModInput) => childNode(m.node, 'bonus');
const wirelessNode = (m: VehicleModInput) => childNode(m.node, 'wirelessbonus');
/** The wireless bonus's field when the mod is wireless and has one, else the bonus's. */
const eitherField = (m: VehicleModInput, field: string) =>
	(m.wirelessOn ? textOf(wirelessNode(m), field) : undefined) ?? textOf(bonusNode(m), field);

/**
 * The pattern most of Vehicle.cs's GetTotal* methods follow: replacing values raise the base
 * (never lower it), then every signed bonus is added on top.
 */
function stat(
	mods: readonly VehicleModInput[],
	field: string,
	name: string,
	base: number,
	opts: { replaceFromEither: boolean }
): number {
	let replaced = base;
	for (const m of active(mods)) {
		if (opts.replaceFromEither) {
			const t = eitherField(m, field);
			if (t) replaced = Math.max(parseVehicleBonus(t, m.rating, base, name, false), replaced);
		} else {
			for (const node of [bonusNode(m), m.wirelessOn ? wirelessNode(m) : undefined]) {
				const t = textOf(node, field);
				if (t) replaced = Math.max(replaced, parseVehicleBonus(t, m.rating, replaced, name, false));
			}
		}
	}
	let bonus = 0;
	for (const m of active(mods)) {
		bonus += parseVehicleBonus(textOf(bonusNode(m), field), m.rating, replaced, name);
		if (m.wirelessOn)
			bonus += parseVehicleBonus(textOf(wirelessNode(m), field), m.rating, replaced, name);
	}
	return replaced + bonus;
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

	// Port of GetTotalBody: base Body plus every bonus (no replacing values).
	const baseBody = num('body');
	let body = baseBody;
	for (const m of active(mods)) {
		body += parseVehicleBonus(textOf(bonusNode(m), 'body'), m.rating, baseBody, 'Body');
		if (m.wirelessOn)
			body += parseVehicleBonus(textOf(wirelessNode(m), 'body'), m.rating, baseBody, 'Body');
	}

	// Port of MaxArmor (Rigger 5 p159: Body + starting Armor) and GetTotalArmor.
	// CHUMMER: the optional drone armor multiplier and drone mod rules aren't modelled.
	const baseArmor = num('armor');
	const maxArmor = Math.max(baseBody + baseArmor, 1);
	const armor = Math.min(
		maxArmor,
		stat(mods, 'armor', 'Armor', baseArmor, { replaceFromEither: false })
	);

	// Port of GetPilot: only replacing values, the highest wins.
	const basePilot = num('pilot');
	let pilot = basePilot;
	for (const m of active(mods))
		pilot = Math.max(
			parseVehicleBonus(eitherField(m, 'pilot'), m.rating, basePilot, 'Pilot', false),
			pilot
		);

	const sensor = stat(mods, 'sensor', 'Sensor', num('sensor'), { replaceFromEither: false });
	const seats = stat(mods, 'seats', 'Seats', num('seats'), { replaceFromEither: true });

	// Port of GetTotalHandling, GetTotalSpeed and GetTotalAccel, with the armor penalty that only
	// bites when armor outweighs three times the body.
	const penalty = Math.max(Math.trunc((Math.min(baseArmor, maxArmor) - body * 3) / 3), 0);
	const moving = (field: string, name: string) => {
		const base = onOff(textOf(node, field));
		const off = 'offroad' + field;
		const offName = 'Offroad' + name;
		// CHUMMER: Chummer works some bonuses out against the other road's value; no mod in the
		// data refers to its own stat, so each bonus uses its own here.
		const on = stat(mods, field, name, base[0], { replaceFromEither: true }) - penalty;
		const offroad = stat(mods, off, offName, base[1], { replaceFromEither: true }) - penalty;
		return pair(base, on, offroad);
	};

	// Port of BasePhysicalBoxes (Rigger 5 p145) and PhysicalCM.
	const baseBoxes = drone ? (input.category === 'Drones: Anthro' ? 8 : 6) : 12;
	const modBoxes = active(mods).reduce(
		(n, m) => n + (Number(textOf(m.node, 'conditionmonitor')) || 0),
		0
	);
	const physicalCM = baseBoxes + divAwayFromZero(body, 2) + modBoxes;

	// Port of Vehicle.cs: GetBaseMatrixAttribute: the device rating defaults to Pilot.
	const dr = textOf(node, 'devicerating');
	const deviceRating = dr !== undefined && Number.isFinite(Number(dr)) ? Number(dr) : pilot;
	const matrixCM = 8 + divAwayFromZero(deviceRating, 2);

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
			}))
	};
}
