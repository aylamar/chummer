// SPDX-License-Identifier: GPL-3.0-or-later
//
// WP2.5: apply each sample custom data pack from Chummer to the base data and snapshot which
// records changed and which operations matched nothing. Reads .fixtures (run `pnpm fixtures`).

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { childText, elementChildren, parseXml, rootOf, serialize, type XDocument } from './dom.ts';
import { applyCustomFiles, customFileKind, type CustomFile } from './merge.ts';

const fixtures = resolve(
	process.env.CHUMMER_FIXTURES ?? join(import.meta.dirname, '../../../.fixtures')
);
const dataDir = join(fixtures, 'data');
const packsDir = join(fixtures, 'customdata');
const haveFixtures = existsSync(dataDir) && existsSync(packsDir);

const baseCache = new Map<string, string>();
const loadBase = (file: string): XDocument | undefined => {
	const path = join(dataDir, file);
	if (!existsSync(path)) return undefined;
	let src = baseCache.get(file);
	if (src === undefined) {
		src = readFileSync(path, 'utf8');
		baseCache.set(file, src);
	}
	return parseXml(src);
};

function walk(dir: string): string[] {
	return readdirSync(dir).flatMap((f) => {
		const p = join(dir, f);
		return statSync(p).isDirectory() ? walk(p) : [p];
	});
}

/** Records keyed by section/record id-or-name, serialized, for diffing. */
function records(doc: XDocument): Map<string, string> {
	const out = new Map<string, string>();
	for (const section of elementChildren(rootOf(doc))) {
		elementChildren(section).forEach((rec, i) => {
			const key = `${section.name}/${rec.name}[${childText(rec, 'id') ?? childText(rec, 'name') ?? `#${i}`}]`;
			out.set(out.has(key) ? `${key}#${i}` : key, serialize(rec));
		});
	}
	return out;
}

interface PackSummary {
	files: string[];
	changed: Record<string, { added: number; removed: number; modified: number }>;
	issues: string[];
}

function applyPack(packDir: string): PackSummary {
	const files = walk(packDir)
		.filter((f) => f.endsWith('.xml') && customFileKind(f))
		.sort();
	const byTarget = new Map<string, CustomFile[]>();
	const summary: PackSummary = {
		files: files.map((f) => relative(packDir, f)),
		changed: {},
		issues: []
	};
	for (const f of files) {
		const name = f.split('/').pop()!;
		const target = name
			.replace(/^(override|custom|amend)_/, '')
			.replace(/^.*?_(?=[a-z]+\.xml$)/, '');
		const list = byTarget.get(target) ?? [];
		list.push({ name, doc: parseXml(readFileSync(f, 'utf8')) });
		byTarget.set(target, list);
	}
	for (const [target, customFiles] of [...byTarget].sort(([a], [b]) => a.localeCompare(b))) {
		const doc = loadBase(target);
		if (!doc) {
			summary.issues.push(`${target}: no such base data file`);
			continue;
		}
		const before = records(doc);
		const report = applyCustomFiles(doc, customFiles);
		const after = records(doc);
		let added = 0;
		let removed = 0;
		let modified = 0;
		for (const [k, v] of after) {
			if (!before.has(k)) added++;
			else if (before.get(k) !== v) modified++;
		}
		for (const k of before.keys()) if (!after.has(k)) removed++;
		summary.changed[target] = { added, removed, modified };
		summary.issues.push(
			...report.issues.map(
				(i) => `${i.file}: ${i.kind} ${i.target}${i.message ? ` (${i.message})` : ''}`
			)
		);
	}
	return summary;
}

describe.skipIf(!haveFixtures)('sample custom data packs', () => {
	const packs = haveFixtures
		? readdirSync(packsDir)
				.filter((d) => statSync(join(packsDir, d)).isDirectory())
				.sort()
		: [];

	it('finds the sample packs', () => {
		expect(packs.length).toBeGreaterThanOrEqual(50);
	});

	it('Bone Lacing Adds to Body swaps damage resistance for a BOD bonus', () => {
		const pack = packs.find((p) => p.startsWith('Bone Lacing'))!;
		const doc = loadBase('cyberware.xml')!;
		const files = walk(join(packsDir, pack))
			.filter((f) => customFileKind(f))
			.map((f) => ({ name: f.split('/').pop()!, doc: parseXml(readFileSync(f, 'utf8')) }));
		const report = applyCustomFiles(doc, files);
		expect(report.issues).toEqual([]);
		const lacing = elementChildren(
			elementChildren(rootOf(doc)).find((s) => s.name === 'cyberwares')!
		).filter((c) => childText(c, 'name')?.startsWith('Bone Lacing'));
		expect(lacing.length).toBe(3);
		for (const item of lacing) {
			const xml = serialize(item);
			expect(xml).not.toContain('<damageresistance>');
			expect(xml).toContain('<specificattribute>');
			expect(xml).toContain('<name>BOD</name>');
		}
	});

	it(
		'applies every pack and snapshots changes and unmatched operations',
		// About 25 s by itself, but up to 2 minutes on a CI runner that is busy with other packages.
		{ timeout: 300_000 },
		() => {
			const results: Record<string, PackSummary> = {};
			for (const pack of packs) results[pack] = applyPack(join(packsDir, pack));
			const noChanges = Object.entries(results)
				.filter(
					([, s]) =>
						s.files.length &&
						Object.values(s.changed).every((c) => !c.added && !c.removed && !c.modified)
				)
				.map(([p]) => p);
			// Every pack should change something; list any that do not, for review.
			expect(noChanges).toMatchSnapshot('packs with no changes');
			expect(results).toMatchSnapshot();
		}
	);
});
