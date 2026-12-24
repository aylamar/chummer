// SPDX-License-Identifier: GPL-3.0-or-later
//
// Read a settings file that Chummer saved in its settings folder: build rules, books and custom
// data choices. It becomes one more record of settings.xml, keyed by its file name.
// Port of Chummer/Backend/Character Settings/CharacterSettings.cs: Load (and its legacy shims).

import { parseXml, rootOf, elementChildren, type XElement } from '@chummer/xml';
import type { DataRecord } from './compile.ts';
import {
	childNode,
	childNodes,
	listOf,
	nodeText,
	numberOf,
	textOf,
	toNodeJson,
	type XmlNodeJson
} from './node.ts';

export interface SettingsFileInput {
	/** File name, e.g. "My Table.xml". Characters name their settings file by it. */
	fileName: string;
	xml: string;
}

/** A custom data folder a settings file turns on. */
export interface CustomDataKey {
	/** As saved: "<guid>>version" for folders with a manifest, else the folder name. */
	key: string;
	guid?: string;
	version?: string;
}

export interface SettingsFile {
	fileName: string;
	name: string;
	buildMethod: string;
	books: string[];
	/** Enabled custom data folders, in load order. */
	customData: CustomDataKey[];
	/** The settings as a settings.xml record whose id is the file name. */
	record: DataRecord;
}

export class SettingsFileError extends Error {}

const METHODS = ['Priority', 'SumtoTen', 'Karma', 'LifeModule'];
const GUID = /^\{?[0-9a-f]{8}(-?[0-9a-f]{4}){3}-?[0-9a-f]{12}\}?$/i;

// Port of CustomDataDirectoryInfo.cs: GetIdFromCharacterSettingsSaveKey.
export function customDataKey(key: string): CustomDataKey {
	const at = key.indexOf('>');
	if (at >= 0 && at + 1 < key.length && GUID.test(key.slice(0, at)))
		return { key, guid: key.slice(0, at), version: key.slice(at + 1) };
	return { key };
}

/** ValueVersion's parts: major, minor, build, revision. */
const versionParts = (v: string | null | undefined): number[] => {
	const parts = (v ?? '').split('.').map((x) => Number.parseInt(x, 10) || 0);
	return [0, 1, 2, 3].map((i) => parts[i] ?? 0);
};

export function compareVersions(a: string | null | undefined, b: string | null | undefined) {
	const [x, y] = [versionParts(a), versionParts(b)];
	for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
	return 0;
}

export interface PackChoice {
	id: string;
	name: string;
	manifestGuid?: string | null;
	version?: string | null;
}

/**
 * The uploaded pack a custom data key names: by manifest guid, closest to the saved version, or
 * else by folder name, newest first. Port of
 * CharacterSettings.cs: RecalculateEnabledCustomDataDirectories.
 */
export function matchCustomData<T extends PackChoice>(
	want: CustomDataKey,
	packs: readonly T[]
): T | undefined {
	const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
	let best: T | undefined;
	if (!want.guid) {
		for (const p of packs)
			if (same(p.name, want.key) && (!best || compareVersions(p.version, best.version) > 0))
				best = p;
		return best;
	}
	const wanted = versionParts(want.version);
	const distance = (v: string | null | undefined) => {
		const have = versionParts(v);
		// Weights as in VersionMatchScore: major 65536, minor 256, build 16777216, revision 1.
		return [65536, 256, 16777216, 1].reduce(
			(n, weight, i) => n + (wanted[i]! - have[i]!) ** 2 * weight,
			0
		);
	};
	for (const p of packs)
		if (
			p.manifestGuid &&
			same(p.manifestGuid, want.guid) &&
			(!best || distance(p.version) < distance(best.version))
		)
			best = p;
	return best;
}

/** The enabled folders in load order, one per guid. Port of the custom data part of Load. */
function enabledCustomData(node: XmlNodeJson): CustomDataKey[] {
	const entries = childNodes(
		childNode(node, 'customdatadirectorynames'),
		'customdatadirectoryname'
	).map((d, i) => {
		const order = Number.parseInt(textOf(d, 'order') ?? '', 10);
		return {
			...customDataKey(textOf(d, 'directoryname') ?? ''),
			// Folders with no load order come last.
			order: Number.isNaN(order) ? Infinity : order,
			i,
			enabled: textOf(d, 'enabled')?.trim().toLowerCase() === 'true'
		};
	});
	entries.sort((a, b) => (a.order === b.order ? a.i - b.i : a.order - b.order));
	const byId = new Map<string, (typeof entries)[number]>();
	for (const e of entries) {
		if (!e.key) continue;
		const id = (e.guid ?? e.key).toLowerCase();
		const had = byId.get(id);
		// A map keeps the place of a replaced entry, as Chummer's dictionary does.
		if (!had || compareVersions(e.version, had.version) > 0) byId.set(id, e);
	}
	return [...byId.values()]
		.filter((e) => e.enabled)
		.map(({ key, guid, version }) => (guid ? { key, guid, version } : { key }));
}

/** Fill in the elements the engine reads from what older Chummer versions saved instead. */
function modernize(node: XmlNodeJson): void {
	const kids = (node.c ??= []);
	const has = (name: string) => kids.some((c) => c.n === name);
	const add = (name: string, value: string | undefined) => {
		if (value !== undefined && !has(name)) kids.push({ n: name, t: value });
	};
	const on = (name: string) => textOf(node, name) === 'True';
	// Chummer reads True and true alike.
	const booleans = (n: XmlNodeJson) => {
		for (const c of n.c ?? [])
			if (c.c) booleans(c);
			else if (c.t && /^\s*(true|false)\s*$/i.test(c.t))
				c.t = c.t.trim().toLowerCase() === 'true' ? 'True' : 'False';
	};
	booleans(node);

	add('nuyenperbpwftm', textOf(node, 'nuyenperbp'));
	add('registeredspriteexpression', textOf(node, 'compiledspriteexpression'));
	add('exceednegativequalitiesnobonus', textOf(node, 'exceednegativequalitieslimit'));
	const contacts = on('freecontactsmultiplierenabled')
		? numberOf(node, 'freekarmacontactsmultiplier', 3)
		: 3;
	add(
		'contactpointsexpression',
		`${on('usetotalvalueforcontacts') ? '{CHA}' : '{CHAUnaug}'} * ${contacts}`
	);
	const knowledge = on('freekarmaknowledgemultiplierenabled')
		? numberOf(node, 'freekarmaknowledgemultiplier', 2)
		: 2;
	add(
		'knowledgepointsexpression',
		`${on('usetotalvalueforknowledge') ? '({INT} + {LOG})' : '({INTUnaug} + {LOGUnaug})'} * ${knowledge}`
	);

	// Essence shows at least two decimals.
	const format = childNode(node, 'essenceformat');
	const decimals = format
		? (nodeText(format).split('.')[1]?.length ?? 0)
		: numberOf(node, 'essencedecimals', 2);
	if (!format) kids.push({ n: 'essenceformat', t: `#,0.${'0'.repeat(Math.max(2, decimals))}` });
	else if (decimals < 2) format.t = `${nodeText(format).split('.')[0] || '0'}.00`;

	const karma = childNode(node, 'karmacost');
	const maneuver = textOf(karma, 'karmamaneuver');
	if (karma?.c && maneuver !== undefined && !childNode(karma, 'karmatechnique'))
		karma.c.push({ n: 'karmatechnique', t: maneuver });

	const old = childNode(node, 'defaultbuild');
	for (const name of ['buildmethod', 'buildpoints', 'availability']) add(name, textOf(old, name));
	const method = childNode(node, 'buildmethod');
	const known = METHODS.find((m) => m.toLowerCase() === textOf(node, 'buildmethod')?.toLowerCase());
	if (method) method.t = known ?? 'Priority';
	else kids.push({ n: 'buildmethod', t: 'Priority' });
	if (known === undefined || known === 'Priority' || known === 'SumtoTen')
		add('qualitykarmalimit', textOf(node, 'buildpoints'));
}

/** The <settings> element, at the root or nested as Chummer's `.//settings` allows. */
function findSettings(el: XElement): XElement | undefined {
	if (el.name === 'settings') return el;
	for (const c of elementChildren(el)) {
		const hit = findSettings(c);
		if (hit) return hit;
	}
	return undefined;
}

/** Parse a settings file. Throws a SettingsFileError with a user-facing message. */
export function parseSettingsFile(input: SettingsFileInput): SettingsFile {
	const fileName = input.fileName.replace(/^.*[\\/]/, '').trim();
	if (!/.\.xml$/i.test(fileName)) throw new SettingsFileError('Choose a settings file (.xml).');
	let root: XElement;
	try {
		root = rootOf(parseXml(input.xml.replace(/^\uFEFF/, '')));
	} catch (e) {
		throw new SettingsFileError('That file is not valid XML.', { cause: e });
	}
	const el = findSettings(root);
	// Chummer's own data/settings.xml is a <chummer> file whose <settings> holds many <setting>s.
	if (!el || elementChildren(el).some((c) => c.name === 'setting'))
		throw new SettingsFileError(
			"That is not a Chummer settings file. Pick one from Chummer's settings folder."
		);
	const node = toNodeJson(el);
	if (!childNode(node, 'name') || !childNode(node, 'karmacost'))
		throw new SettingsFileError(
			"That is not a Chummer settings file. Pick one from Chummer's settings folder."
		);
	modernize(node);
	const name = textOf(node, 'name')?.trim() || fileName.replace(/\.xml$/i, '');
	return {
		fileName,
		name,
		buildMethod: textOf(node, 'buildmethod')!,
		books: [
			...new Set(
				listOf(node, 'books', 'book')
					.map((b) => b.trim())
					.filter(Boolean)
			)
		],
		customData: enabledCustomData(node),
		// CHUMMER: DictionaryKey is the file name for every setting but the built-in ones. The saved
		// <id> is blank, or left over from the setting it was copied from, so it is not a key.
		record: { id: fileName, name, node }
	};
}
