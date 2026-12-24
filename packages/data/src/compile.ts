// SPDX-License-Identifier: GPL-3.0-or-later
//
// Compile a ruleset: base data files plus ordered custom data packs, merged the way Chummer's
// XmlManager does, then normalised into a JSON bundle the engine and browser can use.
// Pure: callers pass file contents in and get a bundle and a report out.

import {
	applyCustomFiles,
	customFileKind,
	elementChildren,
	parseXml,
	rootOf,
	type CustomFile,
	type XDocument
} from '@chummer/xml';
import { toNodeJson, type XmlNodeJson } from './node.ts';
import { parseSettingsFile, type SettingsFileInput } from './settings-file.ts';

export const BUNDLE_FORMAT = 1;

/** Data files that only matter to desktop Chummer's UI and are left out of bundles. */
export const EXCLUDED_FILES = new Set(['sheets.xml', 'tips.xml']);

export interface DataRecord {
	/** GUID from <id>, or '' when the record has none. */
	id: string;
	/** From <name>, or the element text for simple list entries such as categories. */
	name: string;
	category?: string;
	/** Book code from <source>. */
	source?: string;
	page?: string;
	/** The whole record, losslessly. */
	node: XmlNodeJson;
}

export interface Book {
	id: string;
	name: string;
	code: string;
}

export interface RulesBundle {
	format: typeof BUNDLE_FORMAT;
	books: Book[];
	/** Book codes enabled in the ruleset. Empty means all books. */
	enabledBooks: string[];
	/** file name -> section name -> records, e.g. bundle.files['qualities.xml'].qualities. */
	files: Record<string, Record<string, DataRecord[]>>;
}

export interface FileReport {
	file: string;
	records: number;
	parseError?: string;
	customFiles: string[];
	mergeIssues: { file: string; kind: string; target: string; message?: string }[];
	duplicateIds: string[];
}

export interface CompileReport {
	files: FileReport[];
	/** Custom pack files that target a data file the base pack does not have. */
	orphanCustomFiles: string[];
	/** Errors in custom files that could not be parsed. */
	customParseErrors: { file: string; message: string }[];
}

export interface PackInput {
	/** Pack name, used in reports. */
	name: string;
	/** Relative path -> XML text. Only override_/custom_/amend_ files are used. */
	files: Record<string, string>;
}

export interface CompileInput {
	/** Base data files: file name (e.g. "qualities.xml") -> XML text. */
	base: Record<string, string>;
	/** Custom data packs, applied in order. */
	packs?: PackInput[];
	enabledBooks?: string[];
	/** A settings file from Chummer's settings folder, added to the settings.xml records. */
	settingsFile?: SettingsFileInput;
}

const baseName = (path: string) => path.split(/[\\/]/).pop() ?? path;

/** Turn one section child element into a DataRecord. */
export function toRecord(node: XmlNodeJson): DataRecord {
	const get = (n: string) => node.c?.find((c) => c.n === n);
	const text = (n: string) => {
		const c = get(n);
		return c ? (c.t ?? '') : undefined;
	};
	const rec: DataRecord = {
		id: text('id') ?? '',
		name: text('name') ?? (node.c ? '' : (node.t ?? '')),
		node
	};
	const category = text('category');
	if (category !== undefined) rec.category = category;
	const source = text('source');
	if (source !== undefined) rec.source = source;
	const page = text('page');
	if (page !== undefined) rec.page = page;
	return rec;
}

/** Normalise a merged data document into sections of records. */
export function normalizeDocument(doc: XDocument): Record<string, DataRecord[]> {
	const sections: Record<string, DataRecord[]> = {};
	for (const section of elementChildren(rootOf(doc))) {
		const records = elementChildren(section).map((el) => toRecord(toNodeJson(el)));
		// Some files repeat a section name (sheets.xml); merge them.
		(sections[section.name] ??= []).push(...records);
	}
	return sections;
}

/** Which data file a custom file targets: amend_x_qualities.xml -> qualities.xml. */
export function targetDataFile(
	customPath: string,
	dataFiles: Iterable<string>
): string | undefined {
	const name = baseName(customPath);
	if (!customFileKind(name)) return undefined;
	let best: string | undefined;
	for (const f of dataFiles) {
		if (name.endsWith('_' + f) && (!best || f.length > best.length)) best = f;
	}
	return best;
}

export function compileRuleset(input: CompileInput): {
	bundle: RulesBundle;
	report: CompileReport;
} {
	const report: CompileReport = { files: [], orphanCustomFiles: [], customParseErrors: [] };
	const dataFiles = Object.keys(input.base)
		.map(baseName)
		.filter(
			(f) =>
				f.endsWith('.xml') &&
				!f.startsWith('amend_') &&
				!f.startsWith('custom_') &&
				!f.startsWith('override_')
		)
		.sort();
	const baseByName = new Map(Object.entries(input.base).map(([k, v]) => [baseName(k), v]));

	// Group custom files by target, keeping pack order and file order within a pack.
	const customByTarget = new Map<string, CustomFile[]>();
	for (const pack of input.packs ?? []) {
		for (const path of Object.keys(pack.files).sort()) {
			if (!customFileKind(baseName(path))) continue;
			const target = targetDataFile(path, dataFiles);
			const label = `${pack.name}/${path}`;
			if (!target) {
				report.orphanCustomFiles.push(label);
				continue;
			}
			try {
				const doc = parseXml(pack.files[path]!);
				const list = customByTarget.get(target) ?? [];
				list.push({ name: label, doc });
				customByTarget.set(target, list);
			} catch (e) {
				report.customParseErrors.push({ file: label, message: (e as Error).message });
			}
		}
	}

	const bundle: RulesBundle = {
		format: BUNDLE_FORMAT,
		books: [],
		enabledBooks: input.enabledBooks ?? [],
		files: {}
	};

	for (const file of dataFiles) {
		if (EXCLUDED_FILES.has(file)) continue;
		const custom = customByTarget.get(file) ?? [];
		const fr: FileReport = {
			file,
			records: 0,
			customFiles: custom.map((c) => c.name),
			mergeIssues: [],
			duplicateIds: []
		};
		report.files.push(fr);
		let doc: XDocument;
		try {
			doc = parseXml(baseByName.get(file)!);
		} catch (e) {
			fr.parseError = (e as Error).message;
			continue;
		}
		if (custom.length) {
			// customFileKind() reads the base name, so pack-prefixed names work as labels.
			fr.mergeIssues = applyCustomFiles(doc, custom).issues;
		}
		const sections = normalizeDocument(doc);
		bundle.files[file] = sections;
		const seen = new Set<string>();
		for (const records of Object.values(sections)) {
			fr.records += records.length;
			for (const r of records) {
				if (!r.id) continue;
				if (seen.has(r.id)) fr.duplicateIds.push(r.id);
				seen.add(r.id);
			}
		}
	}

	if (input.settingsFile) {
		const { record } = parseSettingsFile(input.settingsFile);
		((bundle.files['settings.xml'] ??= {}).settings ??= []).push(record);
	}

	bundle.books = (bundle.files['books.xml']?.books ?? []).map((r) => ({
		id: r.id,
		name: r.name,
		code: r.node.c?.find((c) => c.n === 'code')?.t ?? ''
	}));
	return { bundle, report };
}

/** Records of a section, filtered to the enabled books (records without a source always pass). */
export function recordsIn(
	bundle: RulesBundle,
	file: string,
	section: string,
	opts: { allBooks?: boolean } = {}
): DataRecord[] {
	const records = bundle.files[file]?.[section] ?? [];
	if (opts.allBooks || bundle.enabledBooks.length === 0) return records;
	const books = new Set(bundle.enabledBooks);
	return records.filter((r) => !r.source || books.has(r.source));
}
