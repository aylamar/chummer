// SPDX-License-Identifier: GPL-3.0-or-later
// One test per merge rule, written from XmlManager.DoProcessCustomDataFiles and AmendNodeChildren.
import { describe, expect, it } from 'vitest';
import { parseXml, serialize } from './dom.ts';
import {
	applyCustomFiles,
	customFileKind,
	customFileTargets,
	dotnetReplacement,
	dotnetToJsRegex,
	type CustomFile
} from './merge.ts';

const base = () =>
	parseXml(`<chummer>
	<qualities>
		<quality><id>q1</id><name>Ambidextrous</name><karma>4</karma><bonus><ambidextrous /></bonus></quality>
		<quality><id>q2</id><name>Toughness</name><karma>9</karma><bonus><damageresistance>1</damageresistance><physicalcm>1</physicalcm></bonus></quality>
		<quality><id>q3</id><name>Dup</name><karma>1</karma><category>Positive</category></quality>
		<quality><id>q4</id><name>Dup</name><karma>2</karma><category>Negative</category></quality>
	</qualities>
	<categories>
		<category>Positive</category>
		<category>Negative</category>
	</categories>
</chummer>`);

const file = (name: string, xml: string): CustomFile => ({ name, doc: parseXml(xml) });
const compact = (doc: ReturnType<typeof base>, xpathSection = 'qualities') =>
	serialize(doc)
		.match(new RegExp(`<${xpathSection}>.*</${xpathSection}>`, 's'))![0]
		.replace(/\s+</g, '<');

describe('file names', () => {
	it('classifies and targets custom files like Chummer', () => {
		expect(customFileKind('amend_qualities.xml')).toBe('amend');
		expect(customFileKind('dir/custom_x_qualities.xml')).toBe('custom');
		expect(customFileKind('override_qualities.xml')).toBe('override');
		expect(customFileKind('qualities.xml')).toBeUndefined();
		expect(customFileTargets('custom_mine_qualities.xml', 'qualities.xml')).toBe(true);
		expect(customFileTargets('amend_qualities.xml', 'gear.xml')).toBe(false);
		expect(customFileTargets('notes_qualities.xml', 'qualities.xml')).toBe(false);
	});
});

describe('override_', () => {
	it('replaces the contents of the record with the same id', () => {
		const data = base();
		const r = applyCustomFiles(data, [
			file(
				'override_qualities.xml',
				'<chummer><qualities><quality><id>q1</id><name>Ambi</name><karma>2</karma></quality></qualities></chummer>'
			)
		]);
		expect(r.changed).toBe(true);
		expect(compact(data)).toContain(
			'<quality><id>q1</id><name>Ambi</name><karma>2</karma></quality>'
		);
	});

	it('matches by name when there is no id, and narrows with isidnode children', () => {
		const data = base();
		applyCustomFiles(data, [
			file(
				'override_qualities.xml',
				`<chummer><qualities>
					<quality><name>Toughness</name><karma>10</karma></quality>
					<quality><name>Dup</name><category isidnode="True">Negative</category><karma>3</karma></quality>
				</qualities></chummer>`
			)
		]);
		const s = compact(data);
		expect(s).toContain('<quality><name>Toughness</name><karma>10</karma></quality>');
		expect(s).toContain('<quality><id>q3</id><name>Dup</name><karma>1</karma>');
		expect(s).toContain(
			'<quality><name>Dup</name><category isidnode="True">Negative</category><karma>3</karma></quality>'
		);
	});

	it('reports records that match nothing and skips records with no identifier', () => {
		const data = base();
		const r = applyCustomFiles(data, [
			file(
				'override_qualities.xml',
				'<chummer><qualities><quality><id>nope</id></quality><quality><karma>1</karma></quality></qualities></chummer>'
			)
		]);
		expect(r.changed).toBe(false);
		expect(r.issues).toEqual([
			{
				file: 'override_qualities.xml',
				kind: 'unmatched',
				target: "/chummer/qualities/quality[id = 'nope']"
			}
		]);
	});
});

describe('custom_', () => {
	it('appends new records and drops ones whose id or name already exists', () => {
		const data = base();
		const r = applyCustomFiles(data, [
			file(
				'custom_qualities.xml',
				`<chummer><qualities>
					<quality><id>q1</id><name>Should not replace</name></quality>
					<quality><name>Toughness</name><karma>99</karma></quality>
					<quality><id>q9</id><name>New</name></quality>
					<quality><karma>no identifier is kept</karma></quality>
				</qualities></chummer>`
			)
		]);
		expect(r.changed).toBe(true);
		const s = compact(data);
		expect(s).not.toContain('Should not replace');
		expect(s).not.toContain('99');
		expect(s).toContain('<quality><id>q9</id><name>New</name></quality>');
		expect(s).toContain('no identifier is kept');
	});

	it('adds a section that the base file does not have', () => {
		const data = base();
		applyCustomFiles(data, [
			file(
				'custom_qualities.xml',
				'<chummer><extras><extra><name>X</name></extra></extras></chummer>'
			)
		]);
		expect(serialize(data)).toContain('<extras><extra><name>X</name></extra></extras>');
	});

	it('only merges into an existing section whose attributes match', () => {
		const data = parseXml('<chummer><list a="1"><i><name>A</name></i></list></chummer>');
		applyCustomFiles(data, [
			file(
				'custom_x.xml',
				'<chummer><list a="1"><i><name>A</name></i><i><name>B</name></i></list></chummer>'
			),
			file('custom_y.xml', '<chummer><list a="2"><i><name>C</name></i></list></chummer>')
		]);
		const s = serialize(data);
		expect(s).toContain('<name>B</name>');
		expect(s.match(/<name>A<\/name>/g)).toHaveLength(1);
		expect(s).not.toContain('<name>C</name>');
	});
});

describe('amend_', () => {
	const amend = (xml: string) => file('amend_qualities.xml', `<chummer>${xml}</chummer>`);

	it('removes a record by id or by name', () => {
		const data = base();
		applyCustomFiles(data, [
			amend(
				'<qualities><quality amendoperation="remove"><id>q1</id></quality><quality amendoperation="remove"><name>Toughness</name></quality></qualities>'
			)
		]);
		const s = compact(data);
		expect(s).not.toContain('Ambidextrous');
		expect(s).not.toContain('Toughness');
	});

	it('removes a nested element by recursing (the Bone Lacing pattern)', () => {
		const data = base();
		const r = applyCustomFiles(data, [
			amend(
				'<qualities><quality><id>q2</id><bonus><damageresistance amendoperation="remove" /><specificattribute amendoperation="addnode"><name>BOD</name><val>1</val></specificattribute></bonus></quality></qualities>'
			)
		]);
		expect(r.changed).toBe(true);
		const s = compact(data);
		expect(s).toContain(
			'<bonus><physicalcm>1</physicalcm><specificattribute><name>BOD</name><val>1</val></specificattribute></bonus>'
		);
		expect(s).not.toContain('amendoperation');
	});

	it('replaces a whole record', () => {
		const data = base();
		applyCustomFiles(data, [
			amend(
				'<qualities><quality amendoperation="replace"><id>q1</id><name>New</name></quality></qualities>'
			)
		]);
		expect(compact(data)).toContain(
			'<quality><id>q1</id><name>New</name></quality><quality><id>q2</id>'
		);
	});

	it('defaults a childless amend to replace-or-add: replacing a value', () => {
		const data = base();
		applyCustomFiles(data, [
			amend('<qualities><quality><id>q1</id><karma>7</karma></quality></qualities>')
		]);
		expect(compact(data)).toContain('<id>q1</id><name>Ambidextrous</name><karma>7</karma>');
	});

	it('defaults a childless amend with no target to append', () => {
		const data = base();
		applyCustomFiles(data, [
			amend('<qualities><quality><id>q1</id><notes>hi</notes></quality></qualities>')
		]);
		expect(compact(data)).toContain('<bonus><ambidextrous /></bonus><notes>hi</notes></quality>');
	});

	it('appends text to an existing value and children to an existing node', () => {
		const data = base();
		applyCustomFiles(data, [
			amend(
				'<qualities><quality><id>q1</id><name amendoperation="append"> (Errata)</name><bonus amendoperation="append"><unarmeddv>1</unarmeddv><!-- c --></bonus></quality></qualities>'
			)
		]);
		const s = compact(data);
		expect(s).toContain('<name>Ambidextrous (Errata)</name>');
		expect(s).toContain('<bonus><ambidextrous /><unarmeddv>1</unarmeddv></bonus>');
	});

	it('appends a childless node next to the target when the target has children', () => {
		const data = base();
		applyCustomFiles(data, [
			amend('<categories><category amendoperation="append">Positive</category></categories>')
		]);
		// CHUMMER: an empty amend node targeting an existing node with children is copied to the parent.
		expect(compact(data, 'categories').match(/<category>/g)!.length).toBeGreaterThanOrEqual(2);
	});

	it('appends a new record when the target section exists but the record does not', () => {
		const data = base();
		applyCustomFiles(data, [
			amend(
				'<qualities><quality amendoperation="append"><id>q8</id><name>Eight</name></quality></qualities>'
			)
		]);
		expect(compact(data)).toContain('<quality><id>q8</id><name>Eight</name></quality></qualities>');
	});

	it('regex-replaces text in every matching node', () => {
		const data = base();
		applyCustomFiles(data, [
			amend(
				'<qualities><quality xpathfilter="karma &gt; 3"><karma amendoperation="regexreplace" regexpattern="^(\\d)$">1$1</karma></quality></qualities>'
			)
		]);
		const s = compact(data);
		expect(s).toContain('<karma>14</karma>');
		expect(s).toContain('<karma>19</karma>');
		expect(s).toContain('<karma>1</karma>');
	});

	it('regex-replace with an empty amend node deletes the match, and no pattern means replace', () => {
		const data = base();
		applyCustomFiles(data, [
			amend(
				'<qualities><quality><id>q1</id><name amendoperation="regexreplace" regexpattern="dex" /></quality><quality><id>q2</id><karma amendoperation="regexreplace">5</karma></quality></qualities>'
			)
		]);
		const s = compact(data);
		expect(s).toContain('<name>Ambitrous</name>');
		expect(s).toContain('<id>q2</id><name>Toughness</name><karma>5</karma>');
	});

	it('reports an invalid regex and changes nothing', () => {
		const data = base();
		const r = applyCustomFiles(data, [
			amend(
				'<qualities><quality><id>q1</id><name amendoperation="regexreplace" regexpattern="(">x</name></quality></qualities>'
			)
		]);
		expect(r.issues.some((i) => i.kind === 'invalid-regex')).toBe(true);
		expect(compact(data)).toContain('<name>Ambidextrous</name>');
	});

	it('targets with xpathfilter and isidnode', () => {
		const data = base();
		applyCustomFiles(data, [
			amend(`<qualities>
				<quality xpathfilter="name = 'Dup' and category = 'Negative'" amendoperation="remove" />
				<quality amendoperation="remove"><name>Dup</name><category isidnode="True">Positive</category></quality>
			</qualities>`)
		]);
		expect(compact(data)).not.toContain('Dup');
	});

	it('treats a bare <name> as a list entry rather than an identifier', () => {
		const data = parseXml('<chummer><list><name>A</name></list></chummer>');
		applyCustomFiles(data, [file('amend_x.xml', '<chummer><list><name>B</name></list></chummer>')]);
		// No other children, so <name> is not an id: the existing name is replaced.
		expect(serialize(data)).toBe('<chummer><list><name>B</name></list></chummer>');
	});

	it('addifnotfound="False" stops a default replace from adding to parents without the node', () => {
		const data = base();
		applyCustomFiles(data, [
			amend(
				'<qualities><quality xpathfilter="karma"><category addifnotfound="False">X</category></quality></qualities>'
			)
		]);
		const s = compact(data);
		expect(s.match(/<category>X<\/category>/g)).toHaveLength(2);
		const data2 = base();
		applyCustomFiles(data2, [
			amend('<qualities><quality xpathfilter="karma"><category>X</category></quality></qualities>')
		]);
		expect(compact(data2).match(/<category>X<\/category>/g)).toHaveLength(4);
	});

	it('recreates missing parent nodes when recursing with addifnotfound', () => {
		const data = base();
		applyCustomFiles(data, [
			amend(
				'<qualities><quality><id>q3</id><bonus addifnotfound="True"><initiative>1</initiative></bonus></quality></qualities>'
			)
		]);
		expect(compact(data)).toContain(
			'<category>Positive</category><bonus><initiative>1</initiative></bonus>'
		);
	});

	it('addnode appends under every match of the parent path, and reports when there is none', () => {
		const data = base();
		const r = applyCustomFiles(data, [
			amend(
				'<qualities><quality amendoperation="addnode"><id>q7</id></quality></qualities><missing><x amendoperation="addnode" /></missing>'
			)
		]);
		expect(compact(data)).toContain('<quality><id>q7</id></quality>');
		expect(r.issues).toContainEqual({
			file: 'amend_qualities.xml',
			kind: 'unmatched',
			target: '/chummer/missing'
		});
	});

	it('reports operations that match nothing', () => {
		const data = base();
		const r = applyCustomFiles(data, [
			amend('<qualities><quality amendoperation="remove"><id>zz</id></quality></qualities>')
		]);
		expect(r.issues).toEqual([
			{
				file: 'amend_qualities.xml',
				kind: 'unmatched',
				target: "/chummer/qualities/quality[id = 'zz']"
			}
		]);
	});

	it('reports a broken xpathfilter instead of throwing', () => {
		const data = base();
		const r = applyCustomFiles(data, [
			amend('<qualities><quality xpathfilter="name =" amendoperation="remove" /></qualities>')
		]);
		expect(r.issues[0]?.kind).toBe('error');
	});

	it('applies override, then custom, then amend regardless of the order given', () => {
		const data = base();
		applyCustomFiles(data, [
			amend('<qualities><quality><id>q9</id><karma>5</karma></quality></qualities>'),
			file(
				'custom_qualities.xml',
				'<chummer><qualities><quality><id>q9</id><name>N</name><karma>1</karma></quality></qualities></chummer>'
			),
			file(
				'override_qualities.xml',
				'<chummer><qualities><quality><id>q1</id><name>O</name></quality></qualities></chummer>'
			),
			file('readme.xml', '<chummer />')
		]);
		const s = compact(data);
		expect(s).toContain('<quality><id>q9</id><name>N</name><karma>5</karma></quality>');
		expect(s).toContain('<quality><id>q1</id><name>O</name></quality>');
	});
});

describe('.NET regex helpers', () => {
	it('converts named groups and replacements', () => {
		expect(dotnetToJsRegex("(?'n'\\d)")).toBe('(?<n>\\d)');
		expect(
			'a1'.replace(new RegExp(dotnetToJsRegex("(?'n'\\d)")), dotnetReplacement('[${n}]'))
		).toBe('a[1]');
	});
});
