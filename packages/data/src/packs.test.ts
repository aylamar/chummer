// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { detectPacks, parseManifest } from './packs.ts';

const manifest = `<manifest>
	<guid> 091a9694 </guid><version>2</version>
	<authors><author><name>chummer5a</name></author><author><name /></author></authors>
	<descriptions>
		<description><text>Deutsch</text><lang>de-de</lang></description>
		<description><text>English text</text><lang>en-us</lang></description>
	</descriptions>
</manifest>`;

describe('parseManifest', () => {
	it('reads guid, version, authors and the English description', () => {
		expect(parseManifest(manifest)).toEqual({
			guid: '091a9694',
			version: '2',
			authors: ['chummer5a'],
			description: 'English text'
		});
	});

	it('copes with a minimal manifest', () => {
		expect(parseManifest('<manifest />')).toEqual({ authors: [] });
		expect(
			parseManifest(
				'<manifest><descriptions><description><text>Only</text></description></descriptions></manifest>'
			)
		).toEqual({ authors: [], description: 'Only' });
	});
});

describe('detectPacks', () => {
	it('finds a base data folder nested in an upload and ignores junk', () => {
		const packs = detectPacks(
			{
				'chummer/data/books.xml': '<chummer/>',
				'chummer/data/qualities.xml': '<chummer/>',
				'chummer/data/skills.xml': '<chummer/>',
				'chummer/data/readme.txt': 'x',
				'chummer/data/sub/extra.xml': '<chummer/>',
				'__MACOSX/chummer/data/._books.xml': 'junk',
				'chummer/.hidden.xml': '<x/>'
			},
			'upload'
		);
		expect(packs).toHaveLength(1);
		expect(packs[0]).toMatchObject({ kind: 'base', root: 'chummer/data', name: 'data' });
		expect(Object.keys(packs[0]!.files).sort()).toEqual([
			'books.xml',
			'qualities.xml',
			'skills.xml'
		]);
	});

	it('finds several custom packs in a customdata folder, with manifests', () => {
		const packs = detectPacks(
			{
				'customdata/Bone Lacing/manifest.xml': manifest,
				'customdata/Bone Lacing/amend_cyberware.xml': '<chummer/>',
				'customdata\\House\\custom_house_qualities.xml': '<chummer/>',
				'customdata/House/nested/amend_gear.xml': '<chummer/>',
				'customdata/Broken/manifest.xml': '<manifest>',
				'customdata/Broken/amend_gear.xml': '<chummer/>'
			},
			'upload'
		);
		expect(packs.map((p) => [p.kind, p.name])).toEqual([
			['custom', 'Bone Lacing'],
			['custom', 'Broken'],
			['custom', 'House']
		]);
		expect(packs[0]!.manifest?.guid).toBe('091a9694');
		expect(packs[0]!.files).toEqual({ 'amend_cyberware.xml': '<chummer/>' });
		expect(packs[1]!.manifest).toBeUndefined();
		expect(Object.keys(packs[2]!.files).sort()).toEqual([
			'custom_house_qualities.xml',
			'nested/amend_gear.xml'
		]);
	});

	it('names a pack at the upload root after the upload', () => {
		const packs = detectPacks({ 'amend_skills.xml': '<chummer/>' }, 'My Rules');
		expect(packs).toEqual([
			{ kind: 'custom', root: '', name: 'My Rules', files: { 'amend_skills.xml': '<chummer/>' } }
		]);
		const base = detectPacks(
			{ 'books.xml': '<a/>', 'qualities.xml': '<a/>', 'skills.xml': '<a/>' },
			'Core'
		);
		expect(base[0]).toMatchObject({ kind: 'base', root: '', name: 'Core' });
	});

	it('returns nothing for uploads without Chummer data', () => {
		expect(detectPacks({ 'notes.xml': '<a/>', 'x.txt': '' }, 'x')).toEqual([]);
	});
});
