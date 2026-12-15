// SPDX-License-Identifier: GPL-3.0-or-later
import type { RulesBundle } from '@chummer/data';
import type { CharacterInput } from '@chummer/engine';
import { describe, expect, it } from 'vitest';
import { RulesIndex } from './link.ts';
import { compareVersion, parseVersion, upgradeDocument, upgradeXmlText } from './upgrade.ts';

const doc = (extra: Partial<CharacterInput> = {}): CharacterInput => ({
	schemaVersion: 1,
	buildMethod: 'Karma',
	metatype: { name: 'Human' },
	...extra
});

describe('versions', () => {
	it('parses and compares', () => {
		expect(parseVersion('5.202.29')).toEqual([5, 202, 29]);
		expect(parseVersion(undefined)).toEqual([0, 0, 0]);
		expect(parseVersion('5.x')).toEqual([5, 0, 0]);
		expect(compareVersion([5, 202, 0], [5, 202, 0])).toBe(0);
		expect(compareVersion([5, 201, 9], [5, 202, 0])).toBeLessThan(0);
	});
});

describe('upgradeXmlText', () => {
	it('fixes the Corrupter typo in old files only', () => {
		expect(upgradeXmlText('<name>Corruptor</name>', [5, 188, 0])).toBe('<name>Corrupter</name>');
		expect(upgradeXmlText('<name>Corruptor</name>', [5, 190, 0])).toBe('<name>Corruptor</name>');
		expect(upgradeXmlText('<name>Other</name>', [5, 188, 0])).toBe('<name>Other</name>');
	});
});

describe('upgradeDocument', () => {
	it('adds English to created characters with no native language', () => {
		const d = doc({
			created: true,
			knowledgeSkills: [{ id: 'k', name: 'Gangs', type: 'Street', base: 2 }]
		});
		const n = upgradeDocument(d, [5, 200, 0], undefined, { languageLimit: 0 });
		expect(d.knowledgeSkills?.map((k) => [k.name, k.native])).toEqual([
			['Gangs', undefined],
			['English', true]
		]);
		expect(n.changes).toContain('Added English as the native language');
	});

	it('leaves languages with points, and newer files, alone', () => {
		const d = doc({
			knowledgeSkills: [
				{ id: 'a', name: 'Japanese', type: 'Language', base: 1 },
				{ id: 'b', name: 'French', type: 'Language' },
				{ id: 'c', name: 'Spanish', type: 'Language' }
			]
		});
		upgradeDocument(d, [5, 200, 0], undefined, { languageLimit: 0 });
		expect(d.knowledgeSkills?.map((k) => k.native ?? false)).toEqual([false, true, false]);
		const newer = doc({ knowledgeSkills: [{ id: 'b', name: 'French', type: 'Language' }] });
		upgradeDocument(newer, [5, 213, 0], undefined, { languageLimit: 0 });
		expect(newer.knowledgeSkills?.[0]?.native).toBeUndefined();
	});

	it('keeps Reflex Recorder (Skill) when the ruleset still has it', () => {
		const bundle: RulesBundle = {
			format: 1,
			books: [],
			enabledBooks: [],
			files: {
				'bioware.xml': {
					biowares: [{ id: 'r', name: 'Reflex Recorder (Skill)', node: { n: 'bioware' } }]
				}
			}
		};
		const ware = (kind: 'Bioware' | 'Cyberware') => ({
			id: kind,
			name: 'Reflex Recorder (Skill)',
			kind,
			children: []
		});
		const d = doc({ cyberware: [ware('Bioware'), ware('Cyberware')] });
		upgradeDocument(d, [5, 198, 0], new RulesIndex(bundle), { languageLimit: 0 });
		expect((d.cyberware as { name: string }[]).map((c) => c.name)).toEqual([
			'Reflex Recorder (Skill)',
			'Reflex Recorder'
		]);
	});

	it('lists items whose bonus now needs a choice', () => {
		const d = doc({
			qualities: [
				{ id: 'q1', name: 'Inspired', source: 'SASS' },
				{ id: 'q2', name: 'Chain Breaker' },
				{ id: 'q3', name: 'Metatype Quality', origin: 'Metatype' }
			],
			powers: [{ id: 'p', name: 'Enhanced Accuracy (skill)' }]
		});
		const n = upgradeDocument(d, [5, 198, 0], undefined, { languageLimit: 0 });
		expect(n.needsChoice).toEqual([
			'Inspired: pick a specialization',
			'Chain Breaker: pick two spirit types',
			'Enhanced Accuracy (skill): pick the skill again'
		]);
		expect(upgradeDocument(d, [5, 230, 0], undefined, { languageLimit: 0 }).needsChoice).toEqual(
			[]
		);
	});
});
