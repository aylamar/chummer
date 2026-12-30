// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { newCharacter, type Character } from './character.ts';
import { applyCommand, applyCommands, CommandError, type Command } from './commands.ts';
import type { Formula } from './formulas.ts';
import { improvement } from './improvement.ts';
import { buildSheet } from './sheet.ts';
import { isProgram } from './matrix.ts';
import { collectImprovements } from './collect.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe('isProgram (Gear.IsProgram)', () => {
	it('matches program, app, autosoft and skillsoft categories', () => {
		expect(isProgram('Common Programs')).toBe(true);
		expect(isProgram('Hacking Programs')).toBe(true);
		expect(isProgram('Autosofts')).toBe(true);
		expect(isProgram('Skillsofts')).toBe(true);
		expect(isProgram('Commlinks')).toBe(false);
		expect(isProgram(undefined)).toBe(false);
	});
});

describe.skipIf(!haveCharacters)('matrix devices (Gear matrix attributes)', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `m-${++n}` };
	const start = (cmds: Command[]): Character =>
		applyCommands(
			newCharacter({ buildMethod: 'Karma', metatype: { name: 'Human', category: 'Metahuman' } }),
			cmds,
			ctx
		);
	const sheet = (doc: Character) =>
		buildSheet(doc, { rules, improvements: collectImprovements(doc, rules).improvements });

	it('reads a commlink and a cyberdeck from real records', () => {
		const doc = start([
			{ type: 'addItem', kind: 'gear', name: 'Erika Elite' },
			{ type: 'addItem', kind: 'gear', name: 'Microdeck Summit' }
		]);
		const [erika, deck] = sheet(doc).matrixDevices;
		expect(erika).toMatchObject({
			name: 'Erika Elite',
			deviceRating: 4,
			attack: 0,
			sleaze: 0,
			dataProcessing: 4,
			firewall: 4,
			// No <programs>: a commlink's program limit is its device rating.
			programLimit: 4,
			matrixCM: 10,
			commlink: true,
			canSwap: false
		});
		expect(deck).toMatchObject({
			deviceRating: 1,
			attack: 4,
			sleaze: 3,
			dataProcessing: 3,
			firewall: 1,
			programLimit: 1,
			matrixCM: 9,
			canSwap: true
		});
	});

	it('swaps deck attributes and counts equipped programs and mods', () => {
		let doc = start([{ type: 'addItem', kind: 'gear', name: 'Microdeck Summit' }]);
		const id = doc.gear[0]!.id;
		doc = applyCommand(doc, { type: 'swapMatrixAttributes', id, a: 'attack', b: 'firewall' }, ctx);
		doc = applyCommands(
			doc,
			[
				{ type: 'addItem', kind: 'gear', name: 'Armor', parentId: id },
				{ type: 'addItem', kind: 'gear', name: 'Increase Attack Modification', parentId: id }
			],
			ctx
		);
		const d = sheet(doc).matrixDevices[0]!;
		// 1 + the modification's +1; the modification takes 2 boxes.
		expect(d).toMatchObject({ attack: 2, firewall: 4, programs: 1, matrixCM: 7 });
		expect(d.formulas).toMatchObject({
			attack: [
				{
					parts: [
						{ label: 'As listed', value: 1 },
						{ label: 'Increase Attack Modification', value: 1 }
					],
					total: 2
				}
			],
			matrixCM: [
				{
					parts: [
						{ label: 'Every device', value: 8 },
						{ label: 'Device rating 1 ÷ 2, rounded up', value: 1 },
						{ label: 'Increase Attack Modification', value: -2 }
					],
					total: 7
				}
			]
		});
		expect(d.formulas.firewall).toBeUndefined();
	});

	it('shows how a living persona and an overclocked device add up', () => {
		const text = (f: Formula[] | undefined) =>
			f?.map((x) => `${x.parts.map((p) => `${p.label} ${p.value}`).join(' | ')} = ${x.total}`)[0];
		const devices = (
			cmds: Command[],
			change: (doc: Character) => void = () => {},
			imps = false
		) => {
			const doc = start(cmds);
			change(doc);
			const improvements = imps
				? (['LivingPersonaFirewall', 'LivingPersonaMatrixCM'] as const).map((type) =>
						improvement({
							...{ type, value: 0, source: 'Echo', sourceName: 'echo' },
							...{ improvedName: '+2', custom: true, customName: 'Echo' }
						})
					)
				: [];
			return buildSheet(doc, { rules, improvements }).matrixDevices[0]!.formulas;
		};
		const persona = devices(
			[
				{ type: 'setAttribute', abbrev: 'WIL', base: 3 },
				{ type: 'addItem', kind: 'gear', name: 'Living Persona' }
			],
			undefined,
			true
		);
		expect(text(persona.firewall)).toBe('WIL 4 | Echo 2 = 6');
		expect(text(persona.matrixCM)).toBe('Every device 8 | Living Persona 2 = 10');
		const erika = devices([{ type: 'addItem', kind: 'gear', name: 'Erika Elite' }], (doc) => {
			doc.gear[0]!.overclocked = 'attack';
		});
		expect(text(erika.attack)).toBe('Overclocked 1 = 1');
		expect(text(erika.programLimit)).toBe('Device rating as listed 4 = 4');
		expect(erika.deviceRating).toBeUndefined();
		expect(() =>
			applyCommand(
				start([{ type: 'addItem', kind: 'gear', name: 'Erika Elite' }]),
				{ type: 'swapMatrixAttributes', id: 'm-x', a: 'attack', b: 'sleaze' },
				ctx
			)
		).toThrow(CommandError);
	});

	it('uses the active commlink for matrix initiative and tracks matrix damage', () => {
		let doc = start([
			{ type: 'setAttribute', abbrev: 'INT', base: 2 },
			{ type: 'addItem', kind: 'gear', name: 'Erika Elite' },
			{ type: 'addItem', kind: 'gear', name: 'Microdeck Summit' }
		]);
		const [erika, deck] = doc.gear;
		const before = sheet(doc).derived.matrixInitiativeColdValue;
		doc = applyCommand(doc, { type: 'setActiveCommlink', id: erika!.id, active: true }, ctx);
		expect(sheet(doc).derived.matrixInitiativeColdValue).toBe(before + 4);
		doc = applyCommand(doc, { type: 'setActiveCommlink', id: deck!.id, active: true }, ctx);
		const s = sheet(doc);
		expect(s.matrixDevices.map((d) => d.active)).toEqual([false, true]);
		expect(s.derived.matrixInitiativeColdValue).toBe(before + 3);
		doc = applyCommand(doc, { type: 'setMatrixDamage', id: deck!.id, filled: 3 }, ctx);
		expect(sheet(doc).matrixDevices[1]!.matrixCMFilled).toBe(3);
		expect(() =>
			applyCommand(doc, { type: 'setMatrixDamage', id: deck!.id, filled: -1 }, ctx)
		).toThrow(CommandError);
		expect(() => applyCommand(doc, { type: 'setHomeNode', id: deck!.id, home: true }, ctx)).toThrow(
			CommandError
		);
	});

	it('overclocks only with the Overclocker quality', () => {
		let doc = start([{ type: 'addItem', kind: 'gear', name: 'Microdeck Summit' }]);
		const id = doc.gear[0]!.id;
		expect(() =>
			applyCommand(doc, { type: 'setOverclocked', id, attribute: 'sleaze' }, ctx)
		).toThrow(/Overclocker/);
		doc = applyCommands(
			doc,
			[
				{ type: 'addItem', kind: 'quality', name: 'Overclocker' },
				{ type: 'setOverclocked', id, attribute: 'sleaze' }
			],
			ctx
		);
		expect(sheet(doc).matrixDevices[0]).toMatchObject({ sleaze: 4, overclocked: 'sleaze' });
		doc = applyCommand(doc, { type: 'setOverclocked', id }, ctx);
		expect(sheet(doc).matrixDevices[0]!.sleaze).toBe(3);
	});

	it('gives a technomancer a living persona from their mental attributes', () => {
		let doc = start([
			{ type: 'addItem', kind: 'quality', name: 'Technomancer' },
			{ type: 'setAttribute', abbrev: 'CHA', base: 3 },
			{ type: 'setAttribute', abbrev: 'INT', base: 4 },
			{ type: 'setAttribute', abbrev: 'LOG', base: 2 },
			{ type: 'setAttribute', abbrev: 'WIL', base: 1 },
			{ type: 'setAttribute', abbrev: 'RES', base: 3 }
		]);
		const persona = sheet(doc).matrixDevices.find((d) => d.name === 'Living Persona')!;
		expect(doc.gear[0]).toMatchObject({ name: 'Living Persona', includedInParent: true });
		// Each attribute is its base plus the metatype minimum of 1.
		expect(persona).toMatchObject({
			deviceRating: 4,
			attack: 4,
			sleaze: 5,
			dataProcessing: 3,
			firewall: 2,
			matrixCM: 10
		});
		const tm = doc.qualities.find((q) => q.name === 'Technomancer')!;
		doc = applyCommand(doc, { type: 'removeItem', kind: 'quality', id: tm.id }, ctx);
		expect(doc.gear).toEqual([]);
	});

	it('refuses matrix commands that do not fit the device', () => {
		const doc = start([
			{ type: 'addItem', kind: 'gear', name: 'Microdeck Summit' },
			{ type: 'addItem', kind: 'gear', name: 'Medkit', rating: 1 },
			{ type: 'addItem', kind: 'quality', name: 'Overclocker' }
		]);
		const [deck, medkit] = doc.gear;
		const bad: Command[] = [
			{ type: 'setMatrixDamage', id: 'nope', filled: 1 },
			{ type: 'swapMatrixAttributes', id: medkit!.id, a: 'attack', b: 'sleaze' },
			{ type: 'swapMatrixAttributes', id: deck!.id, a: 'attack', b: 'luck' as never },
			{ type: 'setOverclocked', id: medkit!.id, attribute: 'attack' },
			{ type: 'setOverclocked', id: deck!.id, attribute: 'luck' as never },
			{ type: 'setActiveCommlink', id: medkit!.id, active: true },
			{ type: 'setMatrixDamage', id: deck!.id, filled: 1.5 }
		];
		for (const cmd of bad) expect(() => applyCommand(doc, cmd, ctx)).toThrow(CommandError);
		let next = applyCommand(
			doc,
			{ type: 'setOverclocked', id: deck!.id, attribute: 'attack' },
			ctx
		);
		next = applyCommand(next, { type: 'setOverclocked', id: deck!.id }, ctx);
		expect(next.gear[0]!.overclocked).toBeUndefined();
		next = applyCommand(next, { type: 'setActiveCommlink', id: medkit!.id, active: false }, ctx);
		next = applyCommand(next, { type: 'setHomeNode', id: deck!.id, home: false }, ctx);
		expect(next.gear[0]!.homeNode).toBe(false);
	});
});
