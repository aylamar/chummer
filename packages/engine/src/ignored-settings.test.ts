// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex, type DataRecord, type XmlNodeJson } from '@chummer/data';
import { buildSettings, checkBuild } from './build.ts';
import { newCharacter } from './character.ts';
import { collectImprovements } from './collect.ts';
import { applyCommands } from './commands.ts';
import { ignoredSettings, STANDARD_SETTING_ID } from './ignored-settings.ts';
import { buildSheet } from './sheet.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

const human = { name: 'Human', category: 'Metahuman' };

describe.skipIf(!haveCharacters)('an imported settings file', () => {
	const bundle = dataBundle();
	const stock = bundle.files['settings.xml']!.settings!;
	const standard = stock.find((r) => r.id === STANDARD_SETTING_ID)!;
	/** Standard with some options changed; `karma` changes go in <karmacost>. */
	const file = (
		changes: XmlNodeJson[],
		karma: XmlNodeJson[] = [],
		id = 'My Table.xml'
	): DataRecord => {
		const put = (kids: XmlNodeJson[], more: XmlNodeJson[]) => [
			...kids.filter((k) => !more.some((m) => m.n === k.n)),
			...more
		];
		const costs = standard.node.c!.find((k) => k.n === 'karmacost')!;
		return {
			id,
			name: 'My Table',
			node: {
				n: 'settings',
				c: put(standard.node.c!, [...changes, { n: 'karmacost', c: put(costs.c!, karma) }])
			}
		};
	};
	const withFile = (r: DataRecord) =>
		new RulesIndex({
			...bundle,
			files: { ...bundle.files, 'settings.xml': { settings: [...stock, r] } }
		});

	it('lists only changed options that the engine does not read', () => {
		expect(ignoredSettings(file([]), standard)).toEqual([]);
		const changed = file(
			[
				{ n: 'availability', t: '14' },
				{ n: 'bannedwaregrades' },
				{ n: 'redlinerexclusion' },
				{ n: 'registeredspriteexpression', t: '{LOG}' },
				{ n: 'nuyenformat', t: '0' },
				{ n: 'restrictedcostmultiplier', t: '2' },
				{ n: 'dicepenaltysustaining', t: '2.0' },
				{ n: 'maxskillrating', t: '12' },
				{ n: 'maxskillratingcreate', t: '7' },
				{ n: 'allowobsolescentupgrade', t: 'False' },
				{ n: 'somethingnew', t: 'True' }
			],
			[
				{ n: 'karmaattribute', t: '4' },
				{ n: 'karmajoingroup', t: '9' }
			]
		);
		expect(ignoredSettings(changed, standard)).toEqual([
			{ option: 'restrictedcostmultiplier', value: '2', standard: '1' },
			{ option: 'maxskillratingcreate', value: '7', standard: '6' },
			{ option: 'somethingnew', value: 'True', standard: 'none' },
			{ option: 'karmajoingroup', value: '9', standard: '5' }
		]);
	});

	it('is found by its file name, even when that is the name of a stock setting', () => {
		const rules = withFile(file([{ n: 'buildpoints', t: '33' }], [], 'Standard.xml'));
		const at = (settings: string) =>
			buildSettings(newCharacter({ buildMethod: 'Priority', metatype: human, settings }), rules);
		expect(at('standard.xml')).toMatchObject({ id: 'Standard.xml', buildKarma: 33 });
		expect(at('Standard')).toMatchObject({ id: STANDARD_SETTING_ID, buildKarma: 25 });
	});

	it('sets the bound spirit and registered sprite limits', () => {
		const problems = (sprites: string, spirits: string, kind: 'Spirit' | 'Sprite') => {
			const rules = withFile(
				file([
					{ n: 'registeredspriteexpression', t: sprites },
					{ n: 'boundspiritexpression', t: spirits }
				])
			);
			const doc = applyCommands(
				newCharacter({ buildMethod: 'Karma', metatype: human, settings: 'My Table.xml' }),
				[{ type: 'setAttribute', abbrev: 'LOG', karma: 2 }],
				{ rules, newId: () => 'x' }
			);
			doc.spirits = [1, 2, 3, 4].map((n) => ({ ...spirit, id: `s${n}`, kind }));
			const { improvements } = collectImprovements(doc, rules);
			const sheet = buildSheet(doc, { rules, improvements });
			return checkBuild(doc, { rules, improvements, sheet }).problems.join('\n');
		};
		const spirit = newCharacter({
			buildMethod: 'Priority',
			metatype: human,
			spirits: [{ id: 's', name: 'Courier Sprite', force: 1, services: 1 } as never]
		}).spirits[0]!;
		// LOG is 3 and CHA is 1.
		expect(problems('{LOG}', '{CHA}', 'Sprite')).toContain(
			'4 registered sprites, more than LOG 3 allows.'
		);
		expect(problems('{LOG} + {CHA}', '{CHA}', 'Sprite')).not.toContain('registered sprites');
		expect(problems('{LOG}', '{CHA} * 2', 'Spirit')).toContain(
			'4 bound spirits, more than the limit of 2.'
		);
	});
});
