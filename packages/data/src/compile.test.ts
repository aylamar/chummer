// SPDX-License-Identifier: GPL-3.0-or-later
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseXml, rootOf, elementChildren } from '@chummer/xml';
import { compileRuleset, recordsIn, targetDataFile, toRecord } from './compile.ts';
import {
	attrOf,
	boolOf,
	childNode,
	childNodes,
	listOf,
	nodeText,
	numberOf,
	textOf,
	toNodeJson,
	toPlain
} from './node.ts';

const qualities = `<chummer>
	<categories><category>Positive</category><category>Negative</category></categories>
	<qualities>
		<quality>
			<id>q1</id><name>Ambidextrous</name><karma>4</karma><category>Positive</category>
			<bonus><ambidextrous /></bonus><source>SR5</source><page>71</page>
		</quality>
		<quality>
			<id>q2</id><name>Lucky</name><karma>12</karma><category>Positive</category><source>RF</source><page>1</page>
		</quality>
		<quality><id>q2</id><name>Dupe</name></quality>
	</qualities>
</chummer>`;
const books = `<chummer><books>
	<book><id>b1</id><name>Core Rulebook</name><code>SR5</code></book>
	<book><id>b2</id><name>Run Faster</name><code>RF</code></book>
</books></chummer>`;

describe('node helpers', () => {
	const node = toNodeJson(
		rootOf(
			parseXml(
				`<skill a="1"><name>Pistols</name><rating>3</rating><bad>x</bad><free /><yes>True</yes><no>False</no>
				<specs><spec>Revolvers</spec><spec>Tasers</spec></specs><mixed>a<b>c</b></mixed></skill>`
			)
		)
	);

	it('reads text, numbers, booleans, lists and attributes', () => {
		expect(textOf(node, 'name')).toBe('Pistols');
		expect(textOf(node, 'missing')).toBeUndefined();
		expect(numberOf(node, 'rating')).toBe(3);
		expect(numberOf(node, 'bad', -1)).toBe(-1);
		expect(numberOf(node, 'missing', 7)).toBe(7);
		expect(boolOf(node, 'free')).toBe(true);
		expect(boolOf(node, 'yes')).toBe(true);
		expect(boolOf(node, 'no')).toBe(false);
		expect(boolOf(node, 'missing')).toBe(false);
		expect(listOf(node, 'specs', 'spec')).toEqual(['Revolvers', 'Tasers']);
		expect(attrOf(node, 'a')).toBe('1');
		expect(childNodes(node, 'missing')).toEqual([]);
		expect(nodeText(childNode(node, 'mixed'))).toBe('ac');
		expect(nodeText(undefined)).toBe('');
	});

	it('makes a plain object for display', () => {
		expect(toPlain(node)).toMatchObject({
			'@a': '1',
			name: 'Pistols',
			specs: { spec: ['Revolvers', 'Tasers'] },
			mixed: { '#text': 'a', b: 'c' }
		});
		expect(toPlain({ n: 'x' })).toBe('');
	});
});

describe('toRecord', () => {
	it('pulls out id, name, category, source and page and keeps the node', () => {
		const sections = compileRuleset({ base: { 'qualities.xml': qualities } }).bundle.files[
			'qualities.xml'
		]!;
		const q = sections.qualities![0]!;
		expect(q).toMatchObject({
			id: 'q1',
			name: 'Ambidextrous',
			category: 'Positive',
			source: 'SR5',
			page: '71'
		});
		expect(textOf(q.node, 'karma')).toBe('4');
		expect(sections.categories!.map((c) => c.name)).toEqual(['Positive', 'Negative']);
		expect(toRecord({ n: 'x' })).toEqual({ id: '', name: '', node: { n: 'x' } });
	});
});

describe('compileRuleset', () => {
	it('compiles base files, reads books and reports duplicate ids', () => {
		const { bundle, report } = compileRuleset({
			base: { 'qualities.xml': qualities, 'books.xml': books, 'sheets.xml': '<chummer />' },
			enabledBooks: ['SR5']
		});
		expect(bundle.books).toEqual([
			{ id: 'b1', name: 'Core Rulebook', code: 'SR5' },
			{ id: 'b2', name: 'Run Faster', code: 'RF' }
		]);
		expect(Object.keys(bundle.files)).toEqual(['books.xml', 'qualities.xml']);
		const q = report.files.find((f) => f.file === 'qualities.xml')!;
		expect(q.records).toBe(5);
		expect(q.duplicateIds).toEqual(['q2']);
		expect(recordsIn(bundle, 'qualities.xml', 'qualities').map((r) => r.name)).toEqual([
			'Ambidextrous',
			'Dupe'
		]);
		expect(recordsIn(bundle, 'qualities.xml', 'qualities', { allBooks: true })).toHaveLength(3);
		expect(recordsIn(bundle, 'nope.xml', 'x')).toEqual([]);
	});

	it('applies custom packs in order and reports issues, orphans and parse errors', () => {
		const { bundle, report } = compileRuleset({
			base: { 'qualities.xml': qualities, 'broken.xml': '<chummer>' },
			packs: [
				{
					name: 'House',
					files: {
						'amend_qualities.xml': `<chummer><qualities>
							<quality><id>q1</id><karma>2</karma></quality>
							<quality amendoperation="remove"><id>zzz</id></quality>
						</qualities></chummer>`,
						'custom_house_qualities.xml':
							'<chummer><qualities><quality><id>q9</id><name>Custom</name></quality></qualities></chummer>',
						'custom_gear.xml': '<chummer />',
						'amend_qualities_bad.xml': '<chummer>',
						'manifest.xml': '<manifest />'
					}
				},
				{
					name: 'Later',
					files: {
						'override_qualities.xml':
							'<chummer><qualities><quality><id>q9</id><name>Overridden</name></quality></qualities></chummer>'
					}
				}
			]
		});
		const names = bundle.files['qualities.xml']!.qualities!.map((r) => r.name);
		// Overrides run before custom files, so the custom quality keeps its own name.
		expect(names).toContain('Custom');
		expect(textOf(bundle.files['qualities.xml']!.qualities![0]!.node, 'karma')).toBe('2');
		const fr = report.files.find((f) => f.file === 'qualities.xml')!;
		expect(fr.customFiles).toEqual([
			'House/amend_qualities.xml',
			'House/custom_house_qualities.xml',
			'Later/override_qualities.xml'
		]);
		expect(fr.mergeIssues).toContainEqual({
			file: 'House/amend_qualities.xml',
			kind: 'unmatched',
			target: "/chummer/qualities/quality[id = 'zzz']"
		});
		expect(report.orphanCustomFiles).toEqual([
			'House/amend_qualities_bad.xml',
			'House/custom_gear.xml'
		]);
		expect(report.files.find((f) => f.file === 'broken.xml')?.parseError).toMatch(/Unclosed/);
	});

	it('maps custom files to the longest matching data file', () => {
		const files = ['skills.xml', 'knowledgeskills.xml', 'qualities.xml'];
		expect(targetDataFile('dir/amend_knowledgeskills.xml', files)).toBe('knowledgeskills.xml');
		expect(targetDataFile('custom_my_skills.xml', files)).toBe('skills.xml');
		expect(targetDataFile('readme.xml', files)).toBeUndefined();
	});
});

// WP3.2 golden test: every record in Chummer's real data survives normalisation.
const dataDir = resolve(
	process.env.CHUMMER_FIXTURES ?? join(import.meta.dirname, '../../../.fixtures'),
	'data'
);
describe.skipIf(!existsSync(dataDir))('Chummer data files', () => {
	const base: Record<string, string> = {};
	if (existsSync(dataDir))
		for (const f of readdirSync(dataDir).filter((f) => f.endsWith('.xml')))
			base[f] = readFileSync(join(dataDir, f), 'utf8');

	it('compiles without errors and keeps every record', () => {
		const { bundle, report } = compileRuleset({ base });
		expect(report.files.filter((f) => f.parseError)).toEqual([]);
		for (const [file, xml] of Object.entries(base)) {
			if (file === 'sheets.xml' || file === 'tips.xml') continue;
			const expected = elementChildren(rootOf(parseXml(xml))).reduce(
				(n, section) => n + elementChildren(section).length,
				0
			);
			const actual = Object.values(bundle.files[file]!).reduce((n, recs) => n + recs.length, 0);
			expect({ file, count: actual }).toEqual({ file, count: expected });
		}
		expect(bundle.books.length).toBeGreaterThan(50);
		expect(bundle.files['qualities.xml']!.qualities!.length).toBeGreaterThan(700);
		const counts = Object.fromEntries(
			Object.entries(bundle.files).map(([f, s]) => [
				f,
				Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.length]))
			])
		);
		expect(counts).toMatchSnapshot();
	});
});
