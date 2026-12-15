// SPDX-License-Identifier: GPL-3.0-or-later
//
// Recognise data packs in a set of uploaded files: Chummer's base data/ folder, or custom data
// folders (with or without a manifest.xml). An upload may hold one pack or a folder of packs.

import { customFileKind, parseXml, rootOf, childText, child, childrenNamed } from '@chummer/xml';

export type PackKind = 'base' | 'custom';

export interface PackManifest {
	guid?: string;
	version?: string;
	description?: string;
	authors: string[];
}

export interface DetectedPack {
	kind: PackKind;
	/** Folder inside the upload that holds the pack ('' for the root). */
	root: string;
	/** Display name: the folder name, or the fallback name for a root pack. */
	name: string;
	manifest?: PackManifest;
	/** Paths relative to `root` -> XML text. Only .xml files are kept. */
	files: Record<string, string>;
}

/** Files that mark a folder as Chummer's base data. */
const BASE_MARKERS = ['books.xml', 'qualities.xml', 'skills.xml'];

const norm = (p: string) => p.replace(/\\/g, '/').replace(/^\.?\//, '');
const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const nameOf = (p: string) => p.slice(p.lastIndexOf('/') + 1);

/** Port of the manifest fields that Chummer's CustomDataDirectoryInfo reads. */
export function parseManifest(xml: string): PackManifest {
	const root = rootOf(parseXml(xml));
	const descriptions = childrenNamed(child(root, 'descriptions') ?? root, 'description');
	const english =
		descriptions.find((d) => childText(d, 'lang')?.toLowerCase() === 'en-us') ?? descriptions[0];
	const manifest: PackManifest = {
		authors: childrenNamed(child(root, 'authors') ?? root, 'author')
			.map((a) => childText(a, 'name') ?? '')
			.filter(Boolean)
	};
	const guid = childText(root, 'guid');
	if (guid) manifest.guid = guid.trim();
	const version = childText(root, 'version');
	if (version) manifest.version = version.trim();
	const text = english ? childText(english, 'text') : undefined;
	if (text) manifest.description = text.trim();
	return manifest;
}

/**
 * Find the packs in an upload. `fallbackName` names a pack that sits at the root of the upload.
 * Junk such as __MACOSX folders and dot-files is ignored.
 */
export function detectPacks(files: Record<string, string>, fallbackName: string): DetectedPack[] {
	const xml = Object.entries(files)
		.map(([p, text]) => [norm(p), text] as const)
		.filter(([p]) => p.toLowerCase().endsWith('.xml'))
		.filter(([p]) => !p.split('/').some((seg) => seg.startsWith('.') || seg === '__MACOSX'));

	const byDir = new Map<string, string[]>();
	for (const [p] of xml) {
		const d = dirOf(p);
		byDir.set(d, [...(byDir.get(d) ?? []), nameOf(p)]);
	}

	const packs: DetectedPack[] = [];
	const claimed = new Set<string>();
	const filesUnder = (root: string) => {
		const out: Record<string, string> = {};
		for (const [p, text] of xml) {
			if (root === '' || p.startsWith(root + '/')) {
				const rel = root === '' ? p : p.slice(root.length + 1);
				out[rel] = text;
			}
		}
		return out;
	};

	// Base data: a folder holding the marker files. Prefer the shallowest.
	const baseDirs = [...byDir]
		.filter(([, names]) => BASE_MARKERS.every((m) => names.includes(m)))
		.map(([d]) => d)
		.sort((a, b) => a.split('/').length - b.split('/').length);
	if (baseDirs[0] !== undefined) {
		const root = baseDirs[0];
		packs.push({
			kind: 'base',
			root,
			name: root ? nameOf(root) : fallbackName,
			files: Object.fromEntries(
				Object.entries(filesUnder(root)).filter(([rel]) => !rel.includes('/'))
			)
		});
		claimed.add(root);
	}

	// Custom packs: folders with a manifest.xml or override_/custom_/amend_ files.
	const customDirs = [...byDir]
		.filter(([d]) => !claimed.has(d))
		.filter(([, names]) => names.includes('manifest.xml') || names.some((n) => customFileKind(n)))
		.map(([d]) => d)
		.sort();
	for (const root of customDirs) {
		// A pack's own subfolders belong to it (Chummer searches custom data folders recursively).
		if (customDirs.some((other) => other !== root && root.startsWith(other + '/'))) continue;
		const all = filesUnder(root);
		const manifestText = all['manifest.xml'];
		const pack: DetectedPack = {
			kind: 'custom',
			root,
			name: root ? nameOf(root) : fallbackName,
			files: Object.fromEntries(Object.entries(all).filter(([rel]) => customFileKind(nameOf(rel))))
		};
		if (manifestText) {
			try {
				pack.manifest = parseManifest(manifestText);
			} catch {
				// A broken manifest does not stop the pack from loading, as in Chummer.
			}
		}
		packs.push(pack);
	}
	return packs;
}
