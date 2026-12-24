// SPDX-License-Identifier: GPL-3.0-or-later
// Reading a settings file saved by desktop Chummer into a ruleset draft for the admin to check.
import {
	compileRuleset,
	matchCustomData,
	parseSettingsFile,
	SettingsFileError
} from '@chummer/data';
import { ignoredSettings, STANDARD_SETTING_ID, type IgnoredSetting } from '@chummer/engine';
import type { AppDb } from '../users.ts';
import { listPacks } from './packs.ts';
import { getDefaultRuleset, listRulesets, settingsFileOf, type BuildMethod } from './rulesets.ts';
import type { PackStorage } from './storage.ts';

/** Settings files are about 12 KB. */
export const MAX_SETTINGS_BYTES = 1024 * 1024;

export interface SettingsDraft {
	/** The ruleset made from a file with this name before, which saving updates. */
	rulesetId: string | null;
	fileName: string;
	xml: string;
	name: string;
	basePackId: string;
	customPackIds: string[];
	enabledBooks: string[];
	defaultBuildMethod: BuildMethod;
	/** Custom data the file turns on that is not uploaded: a folder name, or a guid and version. */
	missingCustomData: string[];
	/** Book codes that neither the base data nor the custom data has. */
	unknownBooks: string[];
	/** Changed options that the app does not apply yet. */
	ignored: IgnoredSetting[];
}

export interface PackBook {
	code: string;
	name: string;
	/** Always enabled, whatever the settings say. */
	permanent: boolean;
}

/** The books a books.xml text defines. */
export function booksIn(xml: string): PackBook[] {
	const text = (book: string, tag: string) =>
		(new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(book)?.[1] ?? '')
			.replaceAll('&apos;', "'")
			.replaceAll('&amp;', '&');
	return [...xml.matchAll(/<book>[\s\S]*?<\/book>/g)]
		.map(([book]) => ({
			code: text(book, 'code'),
			name: text(book, 'name'),
			permanent: /<permanent\s*\/?>/.test(book)
		}))
		.filter((b) => b.code);
}

/** Read a settings file against the uploaded packs. Throws an Error with a user-facing message. */
export async function draftFromSettings(
	db: AppDb,
	storage: PackStorage,
	upload: { fileName: string; bytes: Uint8Array }
): Promise<SettingsDraft> {
	if (upload.bytes.byteLength > MAX_SETTINGS_BYTES)
		throw new SettingsFileError('That file is too large to be a settings file.');
	const xml = new TextDecoder('utf-8').decode(upload.bytes);
	const file = parseSettingsFile({ fileName: upload.fileName, xml });

	const packs = await listPacks(db);
	const existing = (await listRulesets(db)).find(
		(r) => settingsFileOf(r)?.fileName.toLowerCase() === file.fileName.toLowerCase()
	);
	const basePackId =
		existing?.basePackId ??
		(await getDefaultRuleset(db))?.basePackId ??
		packs.find((p) => p.kind === 'base')?.id;
	if (!basePackId) throw new Error("Upload Chummer's data folder first.");

	const custom = packs.filter((p) => p.kind === 'custom');
	const customPackIds: string[] = [];
	const missingCustomData: string[] = [];
	for (const want of file.customData) {
		const pack = matchCustomData(want, custom);
		if (!pack)
			missingCustomData.push(want.guid ? `${want.guid} (version ${want.version})` : want.key);
		else if (!customPackIds.includes(pack.id)) customPackIds.push(pack.id);
	}

	const base = await storage.read(basePackId);
	const baseBooks = booksIn(base['books.xml'] ?? '');
	const known = new Set(baseBooks.map((b) => b.code));
	for (const id of customPackIds)
		for (const [path, text] of Object.entries(await storage.read(id)))
			if (path.endsWith('books.xml')) for (const b of booksIn(text)) known.add(b.code);

	const standard = compileRuleset({
		base: { 'settings.xml': base['settings.xml'] ?? '<chummer/>' }
	}).bundle.files['settings.xml']?.settings?.find((r) => r.id === STANDARD_SETTING_ID);
	return {
		rulesetId: existing?.id ?? null,
		fileName: file.fileName,
		xml,
		name: existing?.name ?? file.name,
		basePackId,
		customPackIds,
		// Port of CharacterSettings.Load: permanent books are always on. This also keeps a file with
		// no books from meaning every book, as an empty list does in a ruleset.
		enabledBooks: [
			...new Set([...file.books, ...baseBooks.filter((b) => b.permanent).map((b) => b.code)])
		],
		defaultBuildMethod: file.buildMethod as BuildMethod,
		missingCustomData,
		unknownBooks: file.books.filter((b) => !known.has(b)),
		ignored: standard ? ignoredSettings(file.record, standard) : []
	};
}
