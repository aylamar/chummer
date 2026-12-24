// SPDX-License-Identifier: GPL-3.0-or-later
// Picks the gameplay settings for a character whose saved settings key is not a known setting.
// Port of Chummer/Backend/Characters/Character.cs: LoadCoreAsync (the settings block and its
// local function CalculateCharacterSettingsMatchScore).
import type { DataRecord } from '@chummer/data';
import { list, num, text, type Node } from './xml.ts';

const INT_MAX = 2147483647;

/** What the save says about the settings it was made with. */
export interface SavedSettings {
	/** <settings>: a built-in setting's id or a settings file name. */
	key: string;
	buildMethod: string;
	created: boolean;
	/** <maxkarma> and <maxnuyen> of saves from before settings files. */
	legacyMaxKarma: number;
	legacyMaxNuyen: number;
	books: string[];
	customData: string[];
}

export function savedSettings(ch: Node): SavedSettings {
	const buildMethod = text(ch, 'buildmethod') ?? '';
	return {
		key: text(ch, 'settings') ?? '',
		buildMethod,
		created: text(ch, 'created') === 'True',
		// The stock setting's values when the save has none (DefaultCharacterSetting is Standard).
		legacyMaxKarma: num(ch, 'maxkarma', 25),
		legacyMaxNuyen: num(ch, 'maxnuyen', 10),
		books: list(ch, 'sources', 'source')
			.map((s) => s.t ?? '')
			.filter(Boolean),
		customData: list(ch, 'customdatadirectorynames', 'directoryname')
			.map((s) => s.t ?? '')
			.filter(Boolean)
	};
}

interface Candidate {
	record: DataRecord;
	buildMethod: string;
	builtIn: boolean;
	buildKarma: number;
	nuyenMaximumBP: number;
	books: string[];
	customData: string[];
}

function candidate(record: DataRecord): Candidate {
	const n = record.node as Node;
	const enabled = list(n, 'customdatadirectorynames', 'customdatadirectoryname')
		.filter((d) => text(d, 'enabled') !== 'False')
		.sort((a, b) => num(a, 'order') - num(b, 'order'))
		.map((d) => text(d, 'directoryname') ?? '');
	return {
		record,
		buildMethod: text(n, 'buildmethod') ?? 'Priority',
		// Imported settings files are keyed by file name, built-in settings by guid.
		builtIn: !/\.xml$/i.test(record.id),
		buildKarma: num(n, 'buildpoints', 25),
		nuyenMaximumBP: num(n, 'nuyenmaxbp', 10),
		books: list(n, 'books', 'book')
			.map((b) => b.t ?? '')
			.filter(Boolean),
		customData: enabled
	};
}

/**
 * The custom data folders a setting enables, in load order. Port of
 * CharacterSettings.EnabledCustomDataDirectoryInfos: Chummer loads every data file of a character
 * with them, so a built-in setting such as Shadowrun Missions Chicago changes the data it uses.
 */
export function settingsCustomData(record: DataRecord): string[] {
	return candidate(record).customData;
}

// Port of CharacterBuildMethodExtensions.UsesPriorityTables.
const usesPriorityTables = (m: string) => m === 'Priority' || m === 'SumtoTen';

/** Port of MathExtensions.FastSqrtAndStandardRound: the square root, rounded up. */
const sqrtUp = (n: number) => Math.ceil(Math.sqrt(Math.ceil(n)));

/** Port of CalculateCharacterSettingsMatchScore. Higher is a better replacement. */
export function settingsMatchScore(saved: SavedSettings, option: Candidate): number {
	let score = INT_MAX;
	let baseline = option.builtIn ? 5 : 4;
	if (saved.created && saved.buildMethod !== 'LifeModule') {
		if (option.buildMethod !== saved.buildMethod)
			score -=
				usesPriorityTables(option.buildMethod) === usesPriorityTables(saved.buildMethod) ? 2 : 4;
		if (saved.legacyMaxKarma !== option.buildKarma)
			score -= Math.min(Math.abs(saved.legacyMaxKarma - option.buildKarma), 2);
		if (saved.legacyMaxNuyen !== option.nuyenMaximumBP)
			score -= Math.min(Math.ceil(Math.abs(saved.legacyMaxNuyen - option.nuyenMaximumBP)), 2);
	} else {
		if (option.buildMethod !== saved.buildMethod) {
			if (usesPriorityTables(option.buildMethod) === usesPriorityTables(saved.buildMethod)) {
				baseline += 2;
				score -= Math.floor(INT_MAX / 2);
			} else {
				baseline += 4;
				score -= INT_MAX;
			}
		}
		score -= sqrtUp(
			(saved.legacyMaxKarma - option.buildKarma) ** 2 +
				(saved.legacyMaxNuyen - option.nuyenMaximumBP) ** 2
		);
	}
	const savedData = saved.customData;
	let customCount = option.customData.length;
	if (customCount === 0) {
		customCount = savedData.length;
		if (customCount > 0) score -= customCount ** 2 * baseline;
	} else if (savedData.length === 0) {
		score -= customCount ** 2 * baseline;
	} else {
		customCount = Math.max(savedData.length, customCount);
		option.customData.forEach((name, i) => {
			const at = savedData.indexOf(name);
			score -= at < 0 ? customCount * baseline : Math.abs(i - at) * baseline;
		});
		const mismatches = savedData.filter((x) => !option.customData.includes(x)).length;
		score -= mismatches * customCount * baseline;
	}
	const books = new Set(saved.books);
	const extraBooks = option.books.filter((b) => !books.delete(b)).length;
	for (const b of option.books) books.delete(b);
	// Missing books weigh much more than extra books.
	score -= (books.size * (customCount + 255) + extraBooks) * baseline;
	return score;
}

/**
 * The settings record Chummer loads the character with: the saved one when it is known (and, for a
 * character in creation, has the saved build method), else the best match by
 * CalculateCharacterSettingsMatchScore, else Standard.
 *
 * CHUMMER: Chummer also accepts a setting whose GetEquatableHashCode equals <settingshashcode>;
 * that hash covers every option and is not ported, so such saves go through the match score.
 * The candidates are the built-in settings and the ruleset's imported settings file; Chummer offers
 * every file in its settings folder.
 */
export function resolveSettings(
	saved: SavedSettings,
	records: readonly DataRecord[]
): { record: DataRecord; replaced: boolean } | undefined {
	if (!records.length) return undefined;
	const byId = (key: string) => records.find((r) => r.id.toLowerCase() === key.toLowerCase());
	const known = byId(saved.key) ?? byId(saved.key.replace(/\.xml$/i, ''));
	const savedMethod = saved.buildMethod || (known ? candidate(known).buildMethod : 'Priority');
	const s = { ...saved, buildMethod: savedMethod };
	if (known && (s.created || candidate(known).buildMethod === savedMethod))
		return { record: known, replaced: false };
	let best: DataRecord | undefined;
	let bestScore = -Infinity;
	for (const r of records) {
		const score = settingsMatchScore(s, candidate(r));
		if (score > bestScore) {
			bestScore = score;
			best = r;
		}
	}
	const standard = records.find((r) => r.id === '223a11ff-80e0-428b-89a9-6ef1c243b8b6');
	const record = best ?? standard ?? records[0]!;
	return { record, replaced: true };
}
