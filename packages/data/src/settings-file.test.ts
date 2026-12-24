// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { compileRuleset } from './compile.ts';
import { childNode, textOf } from './node.ts';
import {
	compareVersions,
	customDataKey,
	matchCustomData,
	parseSettingsFile
} from './settings-file.ts';

const G1 = '2d4f861b-02e4-4689-938b-6db6a77b765f';
const G2 = '11111111-2222-3333-4444-555555555555';
const file = (body: string, karma = '<karmaattribute>5</karmaattribute>') =>
	`<?xml version="1.0" encoding="utf-8"?><settings><id>00000000-0000-0000-0000-000000000000</id><name>My Table</name>${body}<karmacost>${karma}</karmacost></settings>`;
const parse = (body = '', karma?: string) =>
	parseSettingsFile({ fileName: 'My Table.xml', xml: file(body, karma) });
const dir = (name: string, order: number | '', enabled = 'True') =>
	`<customdatadirectoryname><directoryname>${name}</directoryname><order>${order}</order><enabled>${enabled}</enabled></customdatadirectoryname>`;

describe('parseSettingsFile', () => {
	it('keys the settings by file name and reads books and build method', () => {
		const s = parseSettingsFile({
			fileName: 'C:\\Chummer\\settings\\My Table.xml',
			xml:
				'\uFEFF' +
				file(
					'<books><book>SR5</book><book>RG</book><book>SR5</book></books><buildmethod>sumtoten</buildmethod>'
				)
		});
		expect(s).toMatchObject({
			fileName: 'My Table.xml',
			name: 'My Table',
			buildMethod: 'SumtoTen',
			books: ['SR5', 'RG'],
			customData: []
		});
		// The blank id in the file is not used.
		expect(s.record.id).toBe('My Table.xml');
	});

	it('orders enabled custom data, keeping the newest of each guid', () => {
		const s = parse(
			`<customdatadirectorynames>${[
				dir('No order', ''),
				dir('Second', 2),
				dir('Off', 1, 'False'),
				dir(`${G1}&gt;1.2`, 0),
				dir(`${G1}&gt;1.10`, 3),
				dir('', 4)
			].join('')}</customdatadirectorynames>`
		);
		expect(s.customData).toEqual([
			{ key: `${G1}>1.10`, guid: G1, version: '1.10' },
			{ key: 'Second' },
			{ key: 'No order' }
		]);
	});

	it('reads what older Chummer versions saved under other names', () => {
		const old = parse(
			`<nuyenperbp>5000</nuyenperbp><compiledspriteexpression>{LOG}</compiledspriteexpression>
			<exceednegativequalitieslimit>true</exceednegativequalitieslimit>
			<usetotalvalueforcontacts>True</usetotalvalueforcontacts>
			<freecontactsmultiplierenabled>True</freecontactsmultiplierenabled>
			<freekarmacontactsmultiplier>4</freekarmacontactsmultiplier>
			<usetotalvalueforknowledge>True</usetotalvalueforknowledge>
			<freekarmaknowledgemultiplierenabled>True</freekarmaknowledgemultiplierenabled>
			<freekarmaknowledgemultiplier>3</freekarmaknowledgemultiplier>
			<essencedecimals>3</essencedecimals>
			<defaultbuild><buildmethod>Karma</buildmethod><buildpoints>900</buildpoints></defaultbuild>`,
			'<karmamaneuver>6</karmamaneuver>'
		);
		const get = (n: string) => textOf(old.record.node, n);
		expect(old.buildMethod).toBe('Karma');
		expect(get('buildpoints')).toBe('900');
		expect(get('nuyenperbpwftm')).toBe('5000');
		expect(get('registeredspriteexpression')).toBe('{LOG}');
		expect(get('exceednegativequalitiesnobonus')).toBe('True');
		expect(get('contactpointsexpression')).toBe('{CHA} * 4');
		expect(get('knowledgepointsexpression')).toBe('({INT} + {LOG}) * 3');
		expect(get('essenceformat')).toBe('#,0.000');
		expect(textOf(childNode(old.record.node, 'karmacost'), 'karmatechnique')).toBe('6');
	});

	it('fills in defaults, and prefers the newer names', () => {
		const s = parse(
			'<compiledspriteexpression>{LOG}</compiledspriteexpression><registeredspriteexpression>{RES}</registeredspriteexpression><essenceformat>#,0</essenceformat><buildpoints>30</buildpoints>'
		);
		expect(s.buildMethod).toBe('Priority');
		expect(textOf(s.record.node, 'registeredspriteexpression')).toBe('{RES}');
		expect(textOf(s.record.node, 'essenceformat')).toBe('#,0.00');
		expect(textOf(s.record.node, 'qualitykarmalimit')).toBe('30');
		expect(textOf(s.record.node, 'contactpointsexpression')).toBe('{CHAUnaug} * 3');
		expect(parse('<buildmethod>Nope</buildmethod>').buildMethod).toBe('Priority');
	});

	it('rejects other files', () => {
		const bad = (fileName: string, xml: string) => () => parseSettingsFile({ fileName, xml });
		expect(bad('a.zip', file(''))).toThrow('Choose a settings file');
		expect(bad('a.xml', '<settings>')).toThrow('not valid XML');
		expect(bad('a.xml', '<character><name>X</name></character>')).toThrow('not a Chummer settings');
		expect(bad('a.xml', '<settings><name>X</name></settings>')).toThrow('not a Chummer settings');
		expect(
			bad('settings.xml', '<chummer><settings><setting><id>1</id></setting></settings></chummer>')
		).toThrow('not a Chummer settings');
	});

	it('becomes one more settings.xml record in a compiled ruleset', () => {
		const settingsFile = { fileName: 'My Table.xml', xml: file('') };
		const stock =
			'<chummer><settings><setting><id>s1</id><name>Standard</name></setting></settings></chummer>';
		const ids = (base: Record<string, string>) =>
			compileRuleset({ base, settingsFile }).bundle.files['settings.xml']!.settings!.map(
				(r) => r.id
			);
		expect(ids({ 'settings.xml': stock })).toEqual(['s1', 'My Table.xml']);
		expect(ids({})).toEqual(['My Table.xml']);
	});
});

describe('matchCustomData', () => {
	const packs = [
		{ id: 'a', name: 'House Rules', manifestGuid: G1, version: '1.0' },
		{ id: 'b', name: 'house rules', manifestGuid: G1, version: '2.0' },
		{ id: 'c', name: 'Plain', manifestGuid: null, version: null }
	];
	it('matches by guid with the closest version', () => {
		const match = (key: string) => matchCustomData(customDataKey(key), packs)?.id;
		expect(match(`${G1.toUpperCase()}>1.1`)).toBe('a');
		expect(match(`${G1}>2.0`)).toBe('b');
		expect(match(`${G2}>1.0`)).toBeUndefined();
	});
	it('matches by folder name, newest first', () => {
		const match = (key: string) => matchCustomData(customDataKey(key), packs)?.id;
		expect(match('House Rules')).toBe('b');
		expect(match('plain')).toBe('c');
		expect(match('Other')).toBeUndefined();
		expect(customDataKey('Not a guid>1')).toEqual({ key: 'Not a guid>1' });
	});
	it('compares versions part by part', () => {
		expect(compareVersions('1.10', '1.9')).toBeGreaterThan(0);
		expect(compareVersions('1', '1.0.0')).toBe(0);
		expect(compareVersions(null, '1')).toBeLessThan(0);
	});
});
