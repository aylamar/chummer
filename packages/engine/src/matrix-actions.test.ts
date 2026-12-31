// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { childNode, RulesIndex } from '@chummer/data';
import { newCharacter, parseCharacter, type Character } from './character.ts';
import { createImprovements } from './bonus.ts';
import { collectImprovements } from './collect.ts';
import { applyCommand, applyCommands, type Command } from './commands.ts';
import { bookActions, matrixActionName, personaDevice, runsBabyMonitor } from './matrix-actions.ts';
import type { MatrixDevice } from './matrix.ts';
import { itemPrompt } from './prompts.ts';
import { buildSheet } from './sheet.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

it('drops the marks from an action name', () => {
	expect(matrixActionName('Brute Force (1 Mark)')).toBe('Brute Force');
	expect(matrixActionName('Hack on the Fly (3 Mark)')).toBe('Hack on the Fly');
	expect(matrixActionName('Control Device (Free)')).toBe('Control Device (Free)');
});

it('picks the device the persona runs on', () => {
	const device = (name: string, over: Partial<MatrixDevice> = {}) =>
		({
			...{ name, attack: 0, sleaze: 0, dataProcessing: 1, firewall: 1 },
			...{ commlink: true, active: false, homeNode: false, ...over }
		}) as MatrixDevice;
	const link = device('Link');
	const deck = device('Deck', { attack: 5 });
	const persona = device('Living Persona');
	expect(personaDevice([])).toBeUndefined();
	expect(personaDevice([device('Cyberterminal part', { commlink: false })])).toBeUndefined();
	expect(personaDevice([link, deck])).toBe(deck);
	expect(personaDevice([link, deck, persona])).toBe(persona);
	const active = { ...link, active: true };
	expect(personaDevice([active, deck, persona])).toBe(active);
	const home = { ...link, homeNode: true };
	expect(personaDevice([active, home])).toBe(home);
});

describe.skipIf(!haveCharacters)('matrix actions (actions.xml)', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `a-${++n}` };
	const start = (cmds: Command[]): Character =>
		applyCommands(
			newCharacter({ buildMethod: 'Karma', metatype: { name: 'Human', category: 'Metahuman' } }),
			cmds,
			ctx
		);
	const play = (doc: Character, over = rules) =>
		buildSheet(doc, { rules: over, improvements: collectImprovements(doc, over).improvements })
			.matrix;
	const action = (doc: Character, name: string) => {
		const found = play(doc).actions.find((a) => a.name === name);
		if (!found) throw new Error(`No action ${name}`);
		return found;
	};
	const skill = (name: string, base: number): Command => ({ type: 'setSkill', name, base });
	/** Logic 5, Intuition 4, Willpower 3 and a deck with A 4, S 3, DP 3, F 1. */
	const decker = () =>
		start([
			{ type: 'setAttribute', abbrev: 'LOG', base: 4 },
			{ type: 'setAttribute', abbrev: 'INT', base: 3 },
			{ type: 'setAttribute', abbrev: 'WIL', base: 2 },
			skill('Hacking', 5),
			skill('Cybercombat', 4),
			skill('Computer', 3),
			skill('Electronic Warfare', 2),
			{ type: 'addItem', kind: 'gear', name: 'Microdeck Summit' }
		]);

	const sum = (parts: { value: number }[]) => parts.reduce((t, p) => t + p.value, 0);

	it('adds up the dice, limit and test of an action', () => {
		const hack = action(decker(), 'Hack on the Fly');
		expect(hack).toMatchObject({
			type: 'Complex',
			pool: 10,
			parts: [
				{ label: 'Logic', value: 5 },
				{ label: 'Hacking', value: 5 }
			],
			limit: { name: 'Sleaze', value: 3 },
			marks: [
				{ name: '2 marks', dice: -4 },
				{ name: '3 marks', dice: -10 }
			],
			test: 'Logic + Hacking [Sleaze] v. Intuition + Firewall',
			opposed: 'Intuition + Firewall',
			overwatch: true,
			source: 'SR5',
			page: '240'
		});
		expect(hack.text).toMatch(/one net hit on a Matrix Perception test/);
	});

	it('reads every test in the data', () => {
		const { actions, defenses, persona, fullDefense } = play(decker());
		expect(persona).toMatchObject({ name: 'Microdeck Summit', chosen: false });
		expect(actions.length).toBeGreaterThan(50);
		// Only those without a test have no words for one, and nothing is left unread.
		expect(actions.every((a) => a.test || a.pool === null)).toBe(true);
		for (const a of actions) {
			expect(`${a.test} ${a.opposed} ${a.text}`).not.toMatch(/[{}]|Icon:|Target:|Threshold:|Max:/);
			if (a.test) expect(a.pool !== null || a.missing, a.name).toBeTruthy();
			if (a.pool !== null) expect(sum(a.parts), a.name).toBe(a.pool);
		}
		expect(new Set(actions.map((a) => a.name)).size).toBe(actions.length);
		// The data has no record of INT Sleaze Defense, which Squelch and Tag name.
		expect(defenses.find((d) => d.name === 'Intuition + Sleaze')).toMatchObject({
			pool: 7,
			against: ['Squelch', 'Tag']
		});
		expect(defenses.find((d) => d.name === 'Willpower + Firewall')).toMatchObject({ pool: 4 });
		expect(fullDefense).toEqual({ dice: 3, initiativeCost: 10 });
	});

	it('tells thresholds, dice and better skills apart', () => {
		const doc = decker();
		expect(action(doc, 'Detect Target Lock')).toMatchObject({ threshold: 2 });
		expect(action(doc, 'Check Overwatch Score')).toMatchObject({ opposed: '6 dice' });
		expect(action(doc, 'Crack File').opposed).toBe('2 × Rating dice');
		expect(action(doc, 'Trackback').opposed).toBe('10 + Sleaze');
		// Popup takes the better of Hacking and Cybercombat, and of Sleaze and Attack.
		expect(action(doc, 'Popup')).toMatchObject({ pool: 10, limit: { name: 'Attack', value: 4 } });
		// Control Device names its usual test only in its description.
		expect(action(doc, 'Control Device (Free)')).toMatchObject({
			pool: 6,
			limit: { name: 'Sleaze' }
		});
		expect(action(doc, 'Full Matrix Defense')).toMatchObject({
			pool: null,
			initiativeCost: 10,
			text: 'Adds Willpower to Matrix defense for the rest of the Combat Turn.'
		});
	});

	it('says why an action is out of reach', () => {
		const doc = decker();
		expect(action(doc, 'Set Data Bomb')).toMatchObject({
			pool: null,
			missing: 'Needs the Software skill'
		});
		expect(action(doc, 'Erase Matrix Signature').missing).toBe('Needs Resonance');
		const link = start([{ type: 'addItem', kind: 'gear', name: 'Erika Elite' }]);
		expect(action(link, 'Data Spike')).toMatchObject({
			pool: null,
			parts: [],
			missing: 'Erika Elite has no Attack'
		});
		// Defending without Sleaze still takes Logic.
		expect(play(link).defenses.find((d) => d.name === 'Logic + Sleaze')).toMatchObject({
			pool: 1,
			parts: [{ value: 1 }, { value: 0 }]
		});
		// Computer can be defaulted on.
		expect(action(link, 'Matrix Search').parts).toContainEqual({
			label: 'Computer (defaulting)',
			value: -1
		});
		const bare = start([]);
		expect(play(bare).persona).toBeUndefined();
		expect(action(bare, 'Matrix Search').missing).toBe('Needs a commlink, deck or living persona');
		expect(play(bare).defenses[0]!.pool).toBeNull();
	});

	it('uses a specialization that names the action and offers the others', () => {
		const doc = applyCommands(
			decker(),
			[
				{ type: 'addSpecialization', skill: 'Computer', name: 'Matrix Search' },
				{ type: 'addSpecialization', skill: 'Hacking', name: 'Personas' }
			],
			ctx
		);
		expect(action(doc, 'Matrix Search')).toMatchObject({ pool: 9, specializations: [] });
		expect(action(doc, 'Edit File')).toMatchObject({ pool: 8, specializations: [] });
		expect(action(doc, 'Hack on the Fly')).toMatchObject({
			pool: 10,
			specializations: [{ name: 'Personas', dice: 2 }]
		});
	});

	it('takes off wounds and sustaining, never below 0', () => {
		const doc = decker();
		doc.condition.physical = 6;
		expect(action(doc, 'Hack on the Fly')).toMatchObject({ pool: 8 });
		expect(action(doc, 'Hack on the Fly').parts).toContainEqual({ label: 'Wounds', value: -2 });
		expect(play(doc).defenses.find((d) => d.name === 'Willpower + Firewall')!.pool).toBe(2);
	});

	it('adds bonuses for one action: Codeslinger and a paragon', () => {
		const node = rules.find('quality', '', 'Codeslinger')!.node;
		const prompt = itemPrompt(node, decker(), rules);
		expect(prompt).toMatchObject({ kind: 'choice', label: 'Action' });
		expect(prompt?.kind === 'choice' && prompt.options).toContain('Brute Force (1 Mark)');
		expect(() =>
			applyCommand(decker(), { type: 'addItem', kind: 'quality', name: 'Codeslinger' }, ctx)
		).toThrow('Choose an action for Codeslinger.');
		const doc = applyCommand(
			decker(),
			{ type: 'addItem', kind: 'quality', name: 'Codeslinger', extra: 'Brute Force (1 Mark)' },
			ctx
		);
		expect(action(doc, 'Brute Force')).toMatchObject({ pool: 11 });
		expect(action(doc, 'Data Spike')).toMatchObject({ pool: 9 });

		// A paragon that gives a die on Edit File through Computer, and takes one from Snoop.
		const paragon = rules.bundle.files['paragons.xml']!.mentors!.find((m) =>
			JSON.stringify(m.node).includes('Edit File')
		)!;
		const { improvements } = createImprovements(childNode(paragon.node, 'bonus'), {
			source: 'MentorSpirit',
			sourceName: 'p-1',
			rating: 0
		});
		const { actions } = buildSheet(decker(), { rules, improvements }).matrix;
		expect(actions.find((a) => a.name === 'Edit File')!.pool).toBe(9);
		expect(actions.find((a) => a.name === 'Matrix Search')!.pool).toBe(7);
		expect(actions.find((a) => a.name === 'Snoop')!.pool).toBe(5);
	});

	it('counts the programs that run (SR5 p. 245)', () => {
		const deck = decker();
		const run = (...names: string[]) =>
			applyCommands(
				deck,
				names.map((name) => ({
					type: 'addItem',
					kind: 'gear',
					name,
					parentId: deck.gear[0]!.id
				})),
				ctx
			);
		const names = ['Encryption', 'Toolbox', 'Stealth', 'Decryption', 'Virtual Machine', 'Exploit'];
		const doc = run(...names, 'Edit', 'Track', 'Sneak', 'Signal Scrub');
		const [before, after] = [deck, doc].map(
			(d) => buildSheet(d, { rules, improvements: [] }).matrixDevices[0]!
		);
		for (const a of ['attack', 'sleaze', 'dataProcessing', 'firewall'] as const) {
			expect(after![a]).toBe(before![a] + 1);
			const [formula] = after!.formulas[a]!;
			expect(sum(formula!.parts)).toBe(after![a]);
		}
		expect(after!.programLimit).toBe(before!.programLimit + 2);
		expect(after!.running).toEqual(expect.arrayContaining(names));
		// Stealth and Exploit, Toolbox with Edit or Track.
		expect(action(doc, 'Hack on the Fly').limit).toEqual({ name: 'Sleaze', value: 6 });
		expect(action(doc, 'Hack on the Fly').text).toContain('Exploit adds 2 to the limit.');
		expect(action(doc, 'Edit File').limit!.value).toBe(6);
		expect(action(doc, 'Trace Icon').limit!.value).toBe(6);
		expect(action(doc, 'Matrix Search').limit!.value).toBe(4);
		const { defenses, noiseReduction } = play(doc);
		expect(noiseReduction).toEqual({ label: 'Signal Scrub', value: 2 });
		const sneak = defenses.find((d) => d.name.endsWith('with Sneak'))!;
		expect(sneak.against).toEqual(['Trace Icon']);
		expect(sum(sneak.parts)).toBe(sneak.pool);
		expect(defenses.filter((d) => d.against.includes('Trace Icon'))).toHaveLength(1);
		expect(play(deck).noiseReduction).toBeUndefined();

		// One that is not equipped does not run, and a commlink has no Sleaze to raise.
		doc.gear[0]!.children.find((g) => g.name === 'Exploit')!.equipped = false;
		expect(action(doc, 'Hack on the Fly').limit!.value).toBe(4);
		const link = start([{ type: 'addItem', kind: 'gear', name: 'Meta Link' }]);
		const stealthy = applyCommand(
			link,
			{ type: 'addItem', kind: 'gear', name: 'Stealth', parentId: link.gear[0]!.id },
			ctx
		);
		expect(buildSheet(stealthy, { rules, improvements: [] }).matrixDevices[0]!.sleaze).toBe(0);
	});

	it('resists damage taken in the Matrix (SR5 p. 228)', () => {
		const pools = (doc: Character) =>
			Object.fromEntries(play(doc).resist.map((r) => [r.id, r.pool]));
		const deck = decker();
		// Device Rating 1 and Firewall 1; Willpower 3.
		expect(pools(deck)).toEqual({ 'matrix-damage': 2, biofeedback: 4 });
		const doc = applyCommands(
			deck,
			['Armor', 'Shell', 'Biofeedback Filter', 'Defuse'].map((name) => ({
				type: 'addItem',
				kind: 'gear',
				name,
				parentId: deck.gear[0]!.id
			})),
			ctx
		);
		expect(pools(doc)).toEqual({ 'matrix-damage': 5, 'data-bomb': 9, biofeedback: 7 });
		expect(play(start([])).resist).toEqual([]);
	});

	it('gives a technomancer 2 dice on Matrix Perception, and echoes their programs', () => {
		const doc = decker();
		const perceive = action(doc, 'Matrix Perception').pool!;
		expect(action({ ...doc, technomancer: true }, 'Matrix Perception').pool).toBe(perceive + 2);
		const echo = (name: string, extra?: string) => ({ id: name, sourceId: '', name, extra });
		const persona = parseCharacter({
			...doc,
			technomancer: true,
			gear: [{ ...doc.gear[0]!, name: 'Living Persona', children: [] }],
			metamagics: [
				{ ...echo('Resonance [Program]', 'Shell'), kind: 'Echo' },
				{ ...echo('NeuroFilter'), kind: 'Echo' }
			]
		});
		const { resist } = play(persona);
		expect(resist.find((r) => r.id === 'biofeedback')!.parts).toEqual(
			expect.arrayContaining([
				{ label: 'Shell', value: 1 },
				{ label: 'NeuroFilter', value: 1 }
			])
		);
		expect(resist[0]!.note).toContain('Stun');
		const ai = parseCharacter({
			...doc,
			ai: true,
			gear: [{ ...doc.gear[0]!, homeNode: true }],
			aiPrograms: [echo('Encryption')]
		});
		expect(buildSheet(ai, { rules, improvements: [] }).matrixDevices[0]!.firewall).toBe(2);
	});

	it('knows who runs Baby Monitor', () => {
		const doc = decker();
		expect(runsBabyMonitor(doc)).toBe(false);
		const loaded = applyCommand(
			doc,
			{ type: 'addItem', kind: 'gear', name: 'Baby Monitor', parentId: doc.gear[0]!.id },
			ctx
		);
		expect(runsBabyMonitor(loaded)).toBe(true);
		const ware = parseCharacter({
			...doc,
			cyberware: [{ id: 'c', sourceId: '', name: 'Cyberdeck', gear: loaded.gear }]
		});
		expect(runsBabyMonitor({ ...ware, gear: [] })).toBe(true);
		loaded.gear[0]!.children.at(-1)!.equipped = false;
		expect(runsBabyMonitor(loaded)).toBe(false);
		const echo = { id: 'e', sourceId: '', name: 'Resonance [Program]', extra: 'Baby Monitor' };
		expect(runsBabyMonitor(parseCharacter({ ...doc, metamagics: [echo] }))).toBe(true);
		const program = { id: 'p', sourceId: '', name: 'Baby Monitor' };
		expect(runsBabyMonitor(parseCharacter({ ...doc, aiPrograms: [program] }))).toBe(true);
	});

	it("only lists actions of the ruleset's books", () => {
		const core = new RulesIndex({ ...dataBundle(), enabledBooks: ['SR5'] });
		const names = play(decker(), core).actions.map((a) => a.name);
		expect(names).toContain('Data Spike');
		expect(names).not.toContain('Popup');
		expect(bookActions(core).length).toBeGreaterThan(bookActions(core, 'Matrix').length);
		expect(play(decker(), new RulesIndex({ ...dataBundle(), files: {} })).actions).toEqual([]);
	});
});
