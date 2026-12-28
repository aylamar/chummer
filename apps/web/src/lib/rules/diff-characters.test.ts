// SPDX-License-Identifier: GPL-3.0-or-later
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { importChum5 } from '@chummer/chum5';
import { newCharacter, parseCharacter, type Character } from '@chummer/engine';
import { describe, expect, it } from 'vitest';
import { diffCharacters } from './diff-characters.ts';

const blank = () => newCharacter({ buildMethod: 'Karma', metatype: { name: 'Human' } });
/** What `change` does to a character that `start` prepared, as "Heading: change" lines. */
function diff(change: (c: Character) => void, start: (c: Character) => void = () => {}) {
	const before = blank();
	start(before);
	const after = structuredClone(before);
	change(after);
	// As the server reads both: through the schema.
	return diffCharacters(parseCharacter(before), parseCharacter(after)).flatMap((g) =>
		g.changes.map((c) => `${g.title}: ${c}`)
	);
}
const set = (c: Character, patch: object) => Object.assign(c, patch);
const medkit = { id: 'g1', name: 'Medkit', rating: 3 };

describe('diffCharacters', () => {
	it('finds nothing between equal versions, and never hides a difference', () => {
		expect(diff(() => {})).toEqual([]);
		expect(diff((c) => set(c, { sources: ['SR5'] }))).toEqual(['Character: Other details changed']);
	});

	it('tells the basics', () => {
		expect(
			diff((c) => {
				set(c, {
					created: true,
					streetCred: 2,
					settings: 'street.xml',
					tradition: { name: 'Hermetic' }
				});
				c.metatype = { ...c.metatype, metavariant: { sourceId: '', name: 'Nartaki' } };
				c.priorities = { attributes: 'A', talentSkills: [] };
				c.houseRules = { enforceCapacity: false, unknownRule: 3 };
			})
		).toEqual([
			'Character: Mode: creation → career',
			'Character: Metatype: Human → Nartaki',
			'Character: Attributes priority: none → A',
			'Character: Street Cred: 0 → 2',
			'Character: Tradition: none → Hermetic',
			'Character: Gameplay option changed',
			'Character: House rule “Enforce capacity”: not set → no',
			'Character: House rule “unknownRule”: not set → 3'
		]);
	});

	it('shows short texts and only names long ones', () => {
		expect(
			diff((c) => {
				c.identity.name = 'Razor';
				c.identity.gameNotes = 'x'.repeat(100);
				c.identity.notes = 'two\nlines';
			})
		).toEqual([
			'Profile and notes: Name: none → Razor',
			'Profile and notes: Notes changed',
			'Profile and notes: Game notes changed'
		]);
	});

	it('counts points in attributes and skills', () => {
		const pistols = { sourceId: 's1', name: 'Pistols', base: 2, karma: 0, specializations: [] };
		const spec = (name: string) => ({ name, free: false, expertise: false });
		expect(
			diff(
				(c) => {
					c.attributes.AGI = { base: 1, karma: 2 };
					c.attributes.BOD = { base: 0, karma: 0 };
					c.skills = [{ ...pistols, karma: 1, specializations: [spec('Revolvers')] }];
					c.skillGroups = [{ name: 'Stealth', base: 1, karma: 0 }];
					set(c, { knowledgeSkills: [{ id: 'k2', name: 'Bars', type: 'Street', base: 2 }] });
				},
				(c) => {
					c.attributes.BOD = { base: 1, karma: 0 };
					c.skills = [{ ...pistols, specializations: [spec('Tasers')] }];
					set(c, { knowledgeSkills: [{ id: 'k1', name: 'Latin', type: 'Language', base: 1 }] });
				}
			)
		).toEqual([
			'Attributes: Body −1',
			'Attributes: Agility +3',
			'Skills: Pistols +1',
			'Skills: Added Pistols (Revolvers)',
			'Skills: Removed Pistols (Tasers)',
			'Skills: Stealth group +1',
			'Skills: Removed Latin',
			'Skills: Added Bars',
			'Skills: Bars +2'
		]);
	});

	it('names items once, not everything inside them', () => {
		const commlink = {
			id: 'g2',
			name: 'Commlink',
			children: [{ id: 'g3', name: 'Map', extra: 'Seattle' }]
		};
		const added = (c: Character) => set(c, { gear: [medkit, commlink] });
		expect(diff(added, (c) => set(c, { gear: [medkit] }))).toEqual(['Gear: Added Commlink']);
		expect(diff((c) => set(c, { gear: [medkit] }), added)).toEqual(['Gear: Removed Commlink']);
		expect(diff((c) => set(c, { gear: [medkit, { ...commlink, children: [] }] }), added)).toEqual([
			'Gear: Removed Map (Seattle) (Commlink)'
		]);
		expect(
			diff(
				(c) => set(c, { gear: [medkit, { ...commlink, children: [] }, ...commlink.children] }),
				added
			)
		).toEqual(['Gear: Moved Map (Seattle)']);
	});

	it('shows what changed on an item', () => {
		const gun = { id: 'w1', name: 'Ares Predator V', clips: [{ rounds: 15 }] };
		expect(
			diff(
				(c) => {
					set(c, {
						gear: [{ ...medkit, rating: 6, equipped: false, notes: 'New', cost: '5' }],
						weapons: [{ ...gun, clips: [{ rounds: 12 }] }],
						contacts: [{ id: 'c1', name: 'Fixer', role: 'Fixer', loyalty: 3 }],
						initiationGrades: [{ id: 'i1', grade: 1 }],
						calendar: [{ id: 'w', year: 2078, month: 1, week: 2 }]
					});
				},
				(c) =>
					set(c, {
						gear: [medkit],
						weapons: [gun],
						contacts: [{ id: 'c1', role: 'Fixer', loyalty: 1 }]
					})
			)
		).toEqual(
			[
				'Magic and Resonance: Added Grade 1',
				'Gear: Ares Predator V, rounds loaded: 15 → 12',
				'Gear: Medkit, rating: 3 → 6',
				'Gear: Medkit, equipped: yes → no',
				'Gear: Medkit: notes changed',
				'Gear: Changed Medkit',
				'Contacts: Contact, Loyalty: 1 → 3',
				'Calendar: Added Week 2'
			].map((l) => l.replace('Contact, Loyalty', 'Fixer, Loyalty'))
		);
	});

	it('names items that were renamed or have no name', () => {
		const contacts =
			(...list: object[]) =>
			(c: Character) =>
				void set(c, { contacts: list });
		expect(
			diff(
				contacts({ id: 'c1', name: 'Dex' }, { id: 'c2', role: 'Fixer' }, { id: 'c3' }),
				contacts({ id: 'c1', name: 'Dexter' })
			)
		).toEqual(['Contacts: Added Fixer', 'Contacts: Added Unnamed', 'Contacts: Dexter is now Dex']);
		expect(
			diff((c) => set(c, { stackedFoci: [{ id: 's1', gearId: 'g1', gearIds: ['g1'] }] }))
		).toEqual(['Magic and Resonance: Added Stacked focus']);
	});

	it('shows a corrected log entry when the balance stays the same', () => {
		const entry = (reason: string) => (c: Character) =>
			void set(c, { expenses: [{ date: '2078-01-01', amount: 5, reason, type: 'Karma' }] });
		expect(diff(entry('Second run'), entry('Run'))).toEqual([
			'Karma and nuyen: Logged Second run (+5 karma)',
			'Karma and nuyen: Took out of the log: Run (+5 karma)'
		]);
	});

	it('follows the logs, damage, foci, spells and locations', () => {
		const gain = { date: '2078-01-01', amount: 12, reason: 'Run', type: 'Karma' };
		const pay = { date: '2078-01-02', amount: 5000, reason: '', type: 'Nuyen' };
		const start = (c: Character) =>
			set(c, {
				gear: [medkit],
				expenses: [gain],
				sustained: [{ id: 'x', kind: 'Spell', objectId: 'gone' }],
				locations: { gear: ['Home'], armor: [], weapons: [], vehicles: [] }
			});
		expect(
			diff((c) => {
				set(c, { expenses: [pay], foci: [{ gearId: 'g1' }], sustained: [] });
				c.condition.stun = 2;
				c.locations.gear = ['Van'];
			}, start)
		).toEqual([
			'Damage and Edge: Stun damage: 0 → 2',
			'Karma and nuyen: Karma left: 12 → 0',
			'Karma and nuyen: Nuyen left: 0¥ → 5,000¥',
			'Karma and nuyen: Logged No reason (+5,000¥)',
			'Karma and nuyen: Took out of the log: Run (+12 karma)',
			'Magic and Resonance: Bonded Medkit',
			'Effects: Stopped sustaining an item',
			'Gear: Added the location Van',
			'Gear: Removed the location Home'
		]);
	});

	const sample = resolve(
		import.meta.dirname,
		'../../../../../.fixtures/characters/Munin_Career.chum5'
	);
	it.skipIf(!existsSync(sample))('reads a real character (needs pnpm fixtures)', () => {
		const { character } = importChum5(new Uint8Array(readFileSync(sample)), {
			fileName: 'Munin_Career.chum5'
		});
		expect(diffCharacters(character, structuredClone(character))).toEqual([]);
		const later = structuredClone(character);
		const sold = later.weapons.pop()!;
		expect(diffCharacters(character, later)).toEqual([
			{ title: 'Gear', changes: [expect.stringContaining(`Removed ${sold.name}`)] }
		]);
	});
});
