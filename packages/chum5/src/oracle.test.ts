// SPDX-License-Identifier: GPL-3.0-or-later
// Differential test against Chummer itself. The chummer-oracle workflow builds the pinned
// Chummer5a, loads every sample character (and this package's export of each) and writes what
// Chummer computes to .fixtures/oracle/ (tools/chummer-oracle/ChummerWebOracle.cs). This test
// compares the engine with those values; it skips when the oracle has not been fetched.
//
// With ORACLE_EXPORT_DIR set, it first writes this package's export of every sample character
// there, for the workflow to load in Chummer (the round trip).
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compileRuleset, toNodeJson, type XmlNodeJson } from '@chummer/data';
import {
	armorTotalCost,
	buildSheet,
	checkBuild,
	collectImprovements,
	gearTotalCost,
	vehicleTotalCost,
	wareTotalCost,
	weaponTotalCost,
	type Character
} from '@chummer/engine';
import { randomCharacter } from '@chummer/engine/testing';
import { parseXml, rootOf } from '@chummer/xml';
import { describe, expect, it } from 'vitest';
import { exportChum5 } from './export.ts';
import { importChum5 } from './import.ts';
import { itemIds, mergeImprovements } from './improvements.ts';
import { RulesIndex } from './link.ts';

const ROOT = resolve(import.meta.dirname, '../../../.fixtures');
const CHARACTERS = join(ROOT, 'characters');
const DATA = join(ROOT, 'data');
const CUSTOM_DATA = join(ROOT, 'customdata');
const ORACLE = process.env.CHUMMER_ORACLE_DIR ?? join(ROOT, 'oracle');
/** Where the workflow keeps the characters it gave Chummer (generated, extra). */
const INPUT = process.env.CHUMMER_ORACLE_INPUT_DIR ?? join(ROOT, 'oracle-input');
/** Random characters (test-utils/random-character) Chummer loads, by seed. */
const GENERATED = Number(process.env.ORACLE_GENERATED ?? 6);
/**
 * The sample characters Chummer loads: a few complete ones rather than all of them. Between them
 * they cover creation and career mode, Sum to Ten and Priority, magicians, adepts, mystic adepts,
 * technomancers and mundanes, heavy ware, vehicles, martial arts and long expense logs.
 */
export const ORACLE_SAMPLES = [
	'BLUE.chum5',
	'Fuzzy-chargen.chum5',
	'Gangerbean.chum5',
	'Glessner.chum5',
	'Harmony.chum5',
	'Miko.chum5',
	'Munin_Career.chum5',
	'SCSi.chum5',
	'Serpent.chum5',
	'Soma (Career).chum5',
	'Wesson.chum5',
	'Yeti-#ffffff2.chum5'
];
const EXPORT_DIR = process.env.ORACLE_EXPORT_DIR;
const REPORT = resolve(import.meta.dirname, '../reports/oracle-accuracy.md');
const haveData = existsSync(CHARACTERS) && existsSync(DATA);
const haveOracle = haveData && existsSync(join(ORACLE, 'samples'));

const kids = (n: XmlNodeJson | undefined, k: string) => n?.c?.filter((c) => c.n === k) ?? [];
const child = (n: XmlNodeJson | undefined, k: string) => n?.c?.find((c) => c.n === k);
const text = (n: XmlNodeJson | undefined, k: string) => child(n, k)?.t;

/** The rules with the custom data folders given, as far as .fixtures/customdata has them. */
function loadRules(customData: readonly string[] = []) {
	const base: Record<string, string> = {};
	for (const f of readdirSync(DATA))
		if (f.endsWith('.xml')) base[f] = readFileSync(join(DATA, f), 'utf8');
	const packs = customData
		.filter((name) => existsSync(join(CUSTOM_DATA, name)))
		.map((name) => ({
			name,
			files: Object.fromEntries(
				readdirSync(join(CUSTOM_DATA, name))
					.filter((f) => f.endsWith('.xml'))
					.map((f) => [f, readFileSync(join(CUSTOM_DATA, name, f), 'utf8')])
			)
		}));
	return new RulesIndex(compileRuleset({ base, packs }).bundle);
}

/** Rules with custom data, compiled once for each set of folders. */
const withCustomData = new Map<string, RulesIndex>();
const rulesWith = (customData: readonly string[]) => {
	const key = customData.join('\n');
	let rules = withCustomData.get(key);
	if (!rules) withCustomData.set(key, (rules = loadRules(customData)));
	return rules;
};

const sampleFiles = () => ORACLE_SAMPLES.filter((f) => existsSync(join(CHARACTERS, f)));

describe.skipIf(!haveData || !EXPORT_DIR)('characters for the oracle', () => {
	const rules = haveData ? loadRules() : undefined;
	const write = (
		dir: string,
		file: string,
		doc: Character,
		improvements = collectImprovements(doc, rules!).improvements
	) => {
		const sheet = buildSheet(doc, { rules: rules!, improvements });
		mkdirSync(dir, { recursive: true });
		writeFileSync(
			join(dir, file),
			exportChum5(doc, { rules: rules!, improvements, karma: sheet.karma, nuyen: sheet.nuyen })
		);
	};

	it('copies the chosen sample characters and writes their export (the round trip)', () => {
		const files = sampleFiles();
		expect(files).toHaveLength(ORACLE_SAMPLES.length);
		mkdirSync(join(EXPORT_DIR!, 'samples'), { recursive: true });
		for (const file of files) {
			const bytes = new Uint8Array(readFileSync(join(CHARACTERS, file)));
			writeFileSync(join(EXPORT_DIR!, 'samples', file), bytes);
			const imported = importChum5(bytes, { rules });
			write(
				join(EXPORT_DIR!, 'roundtrip'),
				file,
				imported.character,
				importedImprovements(imported, rules!)
			);
		}
		expect(readdirSync(join(EXPORT_DIR!, 'roundtrip'))).toHaveLength(files.length);
	});

	it('writes random characters built through the engine', () => {
		for (let seed = 1; seed <= GENERATED; seed++) {
			let n = 0;
			const newId = () => `20000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
			const { doc } = randomCharacter(seed, rules!, { newId, steps: 8 });
			write(join(EXPORT_DIR!, 'generated'), `seed-${seed}.chum5`, doc);
		}
	});
});

/**
 * The improvements the app gives an imported character (sheets.ts: improvementsFor): the ones
 * Chummer saved, as Chummer loads them, and the engine's for custom improvements.
 */
function importedImprovements(imported: ReturnType<typeof importChum5>, rules: RulesIndex) {
	const { character, savedImprovements } = imported;
	const collected = collectImprovements(character, rules).improvements;
	return mergeImprovements(savedImprovements, collected, character, itemIds(character));
}

/** One compared value. */
interface Check {
	file: string;
	what: string;
	engine: string;
	chummer: string;
}

/** The values compared, by group, with a tally of each. */
class Tally {
	readonly groups = new Map<string, { total: number; matched: number }>();
	readonly misses: Check[] = [];
	add(
		group: string,
		file: string,
		what: string,
		engine: unknown,
		chummer: unknown,
		same?: boolean
	) {
		const g = this.groups.get(group) ?? { total: 0, matched: 0 };
		this.groups.set(group, g);
		g.total++;
		const e = String(engine);
		const c = String(chummer);
		if (same ?? e === c) g.matched++;
		else this.misses.push({ file, what: `${group}: ${what}`, engine: e, chummer: c });
	}
	get total() {
		return [...this.groups.values()].reduce((n, g) => n + g.total, 0);
	}
	get matched() {
		return [...this.groups.values()].reduce((n, g) => n + g.matched, 0);
	}
}

const num = (s: string | undefined) => (s === undefined || s === '' ? NaN : Number(s));
const near = (a: number, b: number, eps = 0.005) => Math.abs(a - b) < eps;
/** Damage and AP strings without spaces, and a leading "+" or "0" AP as Chummer writes them. */
const normal = (s: string | undefined) => (s ?? '').replace(/\s+/g, '').replace(/^\+/, '');
const firstNumber = (s: string | undefined) => Number(/-?\d+/.exec(s ?? '')?.[0] ?? NaN);

function compareCharacter(
	t: Tally,
	file: string,
	path: string,
	oracle: XmlNodeJson,
	rules: RulesIndex,
	made = false
) {
	const bytes = new Uint8Array(readFileSync(path));
	// Chummer loads the data with the custom data the character's setting enables (Shadowrun
	// Missions Chicago: Shadowrun Missions Rules, where Palming can default).
	const first = importChum5(bytes, { rules });
	const custom = first.report.customData.filter((d) => existsSync(join(CUSTOM_DATA, d)));
	if (custom.length) rules = rulesWith(custom);
	const imported = custom.length ? importChum5(bytes, { rules }) : first;
	const { character } = imported;
	// A character made in the app (the generated ones) has the engine's improvements, as in the app.
	const improvements = made
		? collectImprovements(character, rules).improvements
		: importedImprovements(imported, rules);
	const sheet = buildSheet(character, { rules, improvements });

	// Attributes.
	const attrs = new Map(
		[...sheet.attributes, ...sheet.specialAttributes].map((a) => [a.abbrev, a])
	);
	for (const a of kids(child(oracle, 'attributes'), 'attribute')) {
		const abbrev = text(a, 'abbrev') ?? '';
		const mine = attrs.get(abbrev);
		if (!mine) continue;
		t.add('attribute total', file, abbrev, mine.totalValue, text(a, 'totalvalue'));
		t.add('attribute maximum', file, abbrev, mine.totalMaximum, text(a, 'totalmaximum'));
	}

	// Derived values.
	const d = sheet.derived;
	const derived = child(oracle, 'derived');
	const pairs: [string, number][] = [
		['initiativevalue', d.initiativeValue],
		['initiativedice', d.initiativeDice],
		['physicalcm', d.physicalCM],
		['stuncm', d.stunCM],
		['cmoverflow', d.cmOverflow],
		['cmthreshold', d.cmThreshold],
		['limitphysical', d.limitPhysical],
		['limitmental', d.limitMental],
		['limitsocial', d.limitSocial],
		['limitastral', d.limitAstral],
		['armor', d.armor],
		['composure', d.composure],
		['judgeintentions', d.judgeIntentions],
		['memory', d.memory],
		['liftandcarry', d.liftAndCarry],
		['stunrecovery', sheet.recovery.stun],
		['physicalrecovery', sheet.recovery.physical]
	];
	for (const [key, mine] of pairs) {
		const want = text(derived, key);
		if (want === undefined) continue;
		t.add('derived', file, key, mine, want);
	}
	const ess = num(text(derived, 'essence'));
	t.add('derived', file, 'essence', sheet.essence, ess, near(sheet.essence, ess));

	// Skill pools, by name for active skills and by id for knowledge skills.
	const skills = child(oracle, 'skills');
	const byName = new Map(sheet.skills.map((s) => [s.name, s]));
	for (const s of kids(skills, 'skill')) {
		const name = text(s, 'name') ?? '';
		const mine = byName.get(name);
		// Chummer lists every skill; the sheet lists the ones the character has or can default on.
		if (!mine) {
			if (num(text(s, 'rating')) > 0) t.add('skill pool', file, name, 'missing', text(s, 'pool'));
			continue;
		}
		t.add('skill pool', file, name, mine.pool, text(s, 'pool'));
	}
	const knowledge = new Map(sheet.knowledgeSkills.map((s) => [s.id, s]));
	for (const s of kids(skills, 'knowledgeskill')) {
		const mine = knowledge.get(text(s, 'guid') ?? '');
		const name = text(s, 'name') ?? '';
		// CHUMMER: a native language has no pool; Chummer reports int.MaxValue.
		if (!mine || text(s, 'pool') === '2147483647') continue;
		t.add('knowledge pool', file, name, mine.pool, text(s, 'pool'));
	}

	// Weapons, by id.
	const weapons = new Map(sheet.weapons.map((w) => [w.id, w]));
	for (const w of kids(child(oracle, 'weapons'), 'weapon')) {
		const mine = weapons.get(text(w, 'guid') ?? '');
		const name = text(w, 'name') ?? '';
		if (!mine) continue;
		t.add('weapon pool', file, name, mine.pool, text(w, 'dicepool'));
		t.add('weapon damage', file, name, normal(mine.damage), normal(text(w, 'damage')));
		t.add('weapon AP', file, name, normal(mine.ap), normal(text(w, 'ap')));
		t.add(
			'weapon accuracy',
			file,
			name,
			firstNumber(mine.accuracy),
			text(w, 'accuracy'),
			firstNumber(mine.accuracy) === num(text(w, 'accuracy'))
		);
	}

	// Item costs (each top-level item's TotalCost), by id.
	const costCtx = {
		rules,
		improvements,
		attributeTotal: (a: string) => attrs.get(a)?.totalValue ?? 0,
		attributeMaximum: (a: string) => attrs.get(a)?.totalMaximum ?? 0
	};
	const costs = new Map<string, () => number>([
		...character.gear.map((g) => [g.id, () => gearTotalCost(g, costCtx)] as const),
		...character.cyberware.map((w) => [w.id, () => wareTotalCost(w, costCtx)] as const),
		...character.weapons.map((w) => [w.id, () => weaponTotalCost(w, costCtx)] as const),
		...character.armor.map((a) => [a.id, () => armorTotalCost(a, costCtx)] as const),
		...character.vehicles.map((v) => [v.id, () => vehicleTotalCost(v, costCtx)] as const)
	]);
	for (const c of kids(child(oracle, 'costs'), 'item')) {
		const mine = costs.get(text(c, 'guid') ?? '');
		if (!mine) continue;
		const value = mine();
		const want = num(text(c, 'totalcost'));
		t.add(
			'item cost',
			file,
			text(c, 'name') ?? '',
			+value.toFixed(2),
			want,
			near(value, want, 0.5)
		);
	}

	// Creation totals.
	if (text(oracle, 'created') === 'False') {
		const check = checkBuild(character, { rules, improvements, sheet });
		const left = check.pools.nuyen.available - check.pools.nuyen.used;
		const want = num(text(child(oracle, 'totals'), 'nuyenleft'));
		t.add('nuyen left', file, 'nuyen left', left.toFixed(2), want, near(left, want, 0.5));
		const spent = new Map(check.karmaSpent.map((s) => [s.label, s.karma]));
		const sumOf = (tag: string, key: string) =>
			kids(skills, tag).reduce((n, s) => n + (num(text(s, key)) || 0), 0);
		const attrKarma = kids(child(oracle, 'attributes'), 'attribute').reduce(
			(n, a) => n + (num(text(a, 'karmacost')) || 0),
			0
		);
		t.add('karma', file, 'attributes', spent.get('Attributes') ?? 0, attrKarma);
		// Dumps from before these were added have neither.
		const totals = child(oracle, 'totals');
		for (const [tag, label] of [
			['metatypebp', 'Metatype'],
			['nuyenbp', 'Nuyen']
		] as const) {
			const want = text(totals, tag);
			const mine = spent.get(label) ?? 0;
			if (want !== undefined)
				t.add('karma', file, label.toLowerCase(), mine, want, near(mine, num(want), 0.5));
		}
		// Chummer counts specializations in each skill's karma cost.
		t.add(
			'karma',
			file,
			'skills and specializations',
			(spent.get('Active skills') ?? 0) +
				(spent.get('Knowledge skills') ?? 0) +
				(spent.get('Specializations') ?? 0),
			sumOf('skill', 'karmacost') + sumOf('knowledgeskill', 'karmacost')
		);
		t.add(
			'karma',
			file,
			'skill groups',
			spent.get('Skill groups') ?? 0,
			sumOf('skillgroup', 'karmacost')
		);
		const q = child(oracle, 'qualities');
		t.add(
			'karma',
			file,
			'positive qualities',
			spent.get('Positive qualities') ?? 0,
			text(q, 'positivekarma')
		);
		t.add(
			'karma',
			file,
			'negative qualities',
			// Chummer gives the karma gained as a positive number.
			-(spent.get('Negative qualities') ?? 0),
			text(q, 'negativekarma')
		);
	}
}

/** The Chummer values of an exported character against those of the file it came from. */
function compareRoundTrip(t: Tally, file: string, exported: XmlNodeJson, original: XmlNodeJson) {
	const flat = (n: XmlNodeJson, path: string, out: Map<string, string>) => {
		const own = n.c ?? [];
		if (!own.length) {
			out.set(path, n.t ?? '');
			return;
		}
		const seen = new Map<string, number>();
		for (const c of own) {
			// The export gives items new ids, so items are matched by kind and name (with a count
			// for repeats), else by position, and the ids themselves are not compared.
			if (c.n === 'guid') continue;
			const name = text(c, 'name') ?? text(c, 'abbrev') ?? text(c, 'key');
			const id = name === undefined ? c.n : `${text(c, 'kind') ?? c.n}:${name}`;
			const k = seen.get(id) ?? 0;
			seen.set(id, k + 1);
			flat(c, `${path}/${c.n}[${name === undefined ? k : k ? `${name}#${k + 1}` : name}]`, out);
		}
	};
	const a = new Map<string, string>();
	const b = new Map<string, string>();
	flat(original, '', a);
	flat(exported, '', b);
	const same = (x: string | undefined, y: string) =>
		x === y || (x !== undefined && x !== '' && y !== '' && Number(x) === Number(y));
	for (const [k, v] of a) {
		if (k.endsWith('/file[0]') || k.includes('/settings[')) continue;
		const e = b.get(k);
		t.add('round trip', file, k, e ?? 'missing', v, same(e, v));
	}
}

/**
 * Differences that were traced and are not engine bugs, by character. The engine compares with the
 * improvements Chummer saved (importedImprovements), so a file saved by an older Chummer, or with
 * a bug since fixed, no longer differs here: SCSi's Active Hardwires without their Hardwire
 * improvements, Gangerbean's Voice Control saved at rating 0 with rating 1 improvements, and
 * Munin's Glamour and Raven (Alt) Summoning +2.
 */
const KNOWN: Record<string, string[]> = {};

function readOracle(dir: string) {
	if (!existsSync(dir)) return new Map<string, XmlNodeJson>();
	return new Map(
		readdirSync(dir)
			.filter((f) => f.endsWith('.xml'))
			.map((f) => [
				f.replace(/\.xml$/, ''),
				toNodeJson(rootOf(parseXml(readFileSync(join(dir, f), 'utf8'))))
			])
	);
}

describe.skipIf(!haveOracle)('engine against the Chummer oracle', () => {
	it('matches what Chummer computes for the sample characters', () => {
		const rules = loadRules();
		const t = new Tally();
		const samples = readOracle(join(ORACLE, 'samples'));
		const failed: string[] = [];
		// The sample characters, then each folder the workflow gave Chummer besides the round trip.
		const sources: [string, Map<string, XmlNodeJson>, string][] = [['', samples, CHARACTERS]];
		for (const dir of readdirSync(ORACLE))
			if (!['samples', 'roundtrip'].includes(dir) && existsSync(join(INPUT, dir)))
				sources.push([`${dir}/`, readOracle(join(ORACLE, dir)), join(INPUT, dir)]);
		for (const [prefix, oracles, dir] of sources)
			for (const [file, oracle] of oracles) {
				const path = join(dir, `${file}.chum5`);
				if (!existsSync(path)) continue;
				try {
					compareCharacter(t, prefix + file, path, oracle, rules, prefix !== '');
				} catch (e) {
					failed.push(`${prefix}${file}: ${(e as Error).message}`);
				}
			}
		const rt = new Tally();
		for (const [file, exported] of readOracle(join(ORACLE, 'roundtrip'))) {
			const original = samples.get(file);
			if (original) compareRoundTrip(rt, file, exported, original);
		}
		const pct = (m: number, n: number) => (n ? ((100 * m) / n).toFixed(1) : '-');
		const rows = [...t.groups, ...rt.groups].map(
			([g, v]) => `| ${g} | ${v.matched} of ${v.total} | ${pct(v.matched, v.total)}% |`
		);
		const byFile = new Map<string, Check[]>();
		for (const m of [...t.misses, ...rt.misses]) {
			const list = byFile.get(m.file) ?? [];
			list.push(m);
			byFile.set(m.file, list);
		}
		const report = [
			'# Engine against the Chummer oracle',
			'',
			'Generated by `packages/chum5/src/oracle.test.ts` from the output of the chummer-oracle',
			'workflow, which loads every sample character in the pinned Chummer5a and writes what it',
			'computes. "generated/" characters are random builds made through the engine\'s commands',
			'and exported; "round trip" loads this package\'s export of each sample character in',
			'Chummer and compares the result with the original file.',
			'',
			`**${t.matched} of ${t.total} engine values match (${pct(t.matched, t.total)}%); round trip ${rt.matched} of ${rt.total} (${pct(rt.matched, rt.total)}%).**`,
			'',
			'| Values | Match | |',
			'| --- | --- | --- |',
			...rows,
			'',
			...(failed.length ? ['## Errors', '', ...failed.map((f) => `- ${f}`), ''] : []),
			...[...byFile].flatMap(([file, list]) => [
				`## ${file}`,
				'',
				...(KNOWN[file] ?? []).map((k) => `- known: ${k}`),
				...list.map((m) =>
					m.what.startsWith('round trip')
						? `- ${m.what}: export ${m.engine}, original ${m.chummer}`
						: `- ${m.what}: engine ${m.engine}, Chummer ${m.chummer}`
				),
				''
			])
		].join('\n');
		writeFileSync(REPORT, report);
		expect(failed).toEqual([]);
		// Raise as differences are fixed; guards against drifting further from Chummer.
		expect(t.matched / t.total).toBeGreaterThanOrEqual(Number(process.env.ORACLE_MIN ?? 0));
	});
});
