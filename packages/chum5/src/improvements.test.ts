// SPDX-License-Identifier: GPL-3.0-or-later
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compileRuleset } from '@chummer/data';
import { buildSheet, collectImprovements, type Character, type Improvement } from '@chummer/engine';
import { describe, expect, it } from 'vitest';
import { importChum5, savedImprovementsOf } from './import.ts';
import { itemBonuses, itemIds, mergeImprovements } from './improvements.ts';
import { RulesIndex } from './link.ts';

const ROOT = resolve(import.meta.dirname, '../../../.fixtures');
const CHARACTERS = join(ROOT, 'characters');
const DATA = join(ROOT, 'data');
const have = existsSync(join(CHARACTERS, 'SCSi.chum5')) && existsSync(DATA);

const FOCUS = 'aaaaaaaa-0000-4000-8000-000000000001';
const KATANA = 'aaaaaaaa-0000-4000-8000-000000000002';
/** A made-up character with a bonded weapon focus, saved with the given <enabled> value. */
const focusFile = (enabled: string, addToRating: string) => `<?xml version="1.0" encoding="utf-8"?>
<character>
	<appversion>5.225.999</appversion>
	<name>Test</name>
	<metatype>Human</metatype>
	<buildmethod>Priority</buildmethod>
	<created>True</created>
	<newskills><skills><skill>
		<guid>aaaaaaaa-0000-4000-8000-000000000003</guid><name>Blades</name><base>4</base><karma>0</karma>
	</skill></skills></newskills>
	<weapons><weapon>
		<guid>${KATANA}</guid><name>Katana</name><weaponname>Old Faithful</weaponname>
		<category>Blades</category><type>Melee</type><equipped>True</equipped>
	</weapon></weapons>
	<gears><gear>
		<guid>${FOCUS}</guid><name>Weapon Focus</name><category>Foci</category><rating>2</rating>
		<extra>Katana</extra><bonded>True</bonded><equipped>True</equipped>
		<bonus><weaponspecificdice type="Melee">Rating</weaponspecificdice></bonus>
	</gear></gears>
	<improvements><improvement>
		<improvedname>${KATANA}</improvedname><sourcename>${FOCUS}</sourcename><val>2</val><rating>1</rating>
		<improvementttype>WeaponSpecificDice</improvementttype><improvementsource>Gear</improvementsource>
		<custom>False</custom><addtorating>${addToRating}</addtorating><enabled>${enabled}</enabled>
	</improvement></improvements>
</character>`;

describe('savedImprovements', () => {
	it('reads <enabled> and <addtorating> as both numbers and words', () => {
		const read = (enabled: string, add: string) => {
			const [i] = savedImprovementsOf(focusFile(enabled, add));
			return [i!.enabled, i!.addToRating];
		};
		expect(read('1', '1')).toEqual([true, true]);
		expect(read('0', '0')).toEqual([false, false]);
		expect(read('True', 'True')).toEqual([true, true]);
		expect(read('False', 'False')).toEqual([false, false]);
		expect(read('', '')).toEqual([true, false]);
	});

	it.skipIf(!have)("applies a weapon focus from a newer Chummer version's save", () => {
		const base: Record<string, string> = {};
		for (const f of readdirSync(DATA))
			if (f.endsWith('.xml')) base[f] = readFileSync(join(DATA, f), 'utf8');
		const rules = new RulesIndex(compileRuleset({ base }).bundle);
		const { character, savedImprovements } = importChum5(focusFile('1', '0'), { rules });
		const improvements = mergeImprovements(savedImprovements, [], character, itemIds(character));
		const [katana] = buildSheet(character, { rules, improvements }).weapons;
		const [plain] = buildSheet(character, { rules, improvements: [] }).weapons;
		expect(katana!.pool).toBe(plain!.pool + 2);
		expect(katana!.breakdown).toContainEqual({ label: 'Weapon Focus', value: 2 });

		// Bonding and equipping it in the app counts from there on.
		const dice = (doc: Character, from = savedImprovements) => {
			const merged = mergeImprovements(
				from,
				collectImprovements(doc, rules).improvements,
				doc,
				itemIds(character)
			);
			return buildSheet(doc, { rules, improvements: merged }).weapons[0]!.pool - plain!.pool;
		};
		const change = (gear: Partial<Character['gear'][number]>): Character => ({
			...character,
			gear: [{ ...character.gear[0]!, ...gear }]
		});
		const off = savedImprovements.map((i) => ({ ...i, enabled: false }));
		expect(dice(character)).toBe(2);
		expect(dice(change({ equipped: false }))).toBe(0);
		expect(dice(change({ bonded: false }))).toBe(0);
		// Not equipped, or not bonded, when it was imported.
		expect(dice(character, off)).toBe(2);
		expect(dice(character, [])).toBe(2);
		expect(dice(change({ bonded: false }), [])).toBe(0);

		// In a stack, only the stack counts.
		const stacked = (bonded: boolean): Character => ({
			...character,
			gear: [
				{
					...character.gear[0]!,
					id: 'stack-gear',
					sourceId: '',
					name: 'Stacked Focus',
					category: 'Stacked Focus',
					bonded: false
				}
			],
			stackedFoci: [
				{ id: 'stack', gearId: 'stack-gear', bonded, gearIds: [FOCUS], gear: [character.gear[0]!] }
			]
		});
		expect(dice(stacked(true))).toBe(2);
		expect(dice(stacked(false))).toBe(0);
	});
});

describe('itemBonuses', () => {
	const id = (n: number) => `aaaaaaaa-0000-4000-8000-00000000030${n}`;
	const el = (n: string, t: string) => ({ n, t });
	const bonus = (n: string, t: string) => ({ n, c: [el('text', t)] });
	const of = (item: object, saved: object[] = []) =>
		itemBonuses({ n: 'character', c: [item] } as never, saved as never).map((b) => [
			b.sourceName,
			b.extra,
			b.rating,
			b.bonus.c![0]!.t
		]);

	it('keeps what was picked for each choice of a mentor spirit', () => {
		const mentor = (...more: object[]) => ({
			n: 'mentorspirit',
			c: [
				el('guid', id(1)),
				el('name', 'Sea'),
				el('extra', 'Swimming'),
				bonus('bonus', 'own'),
				bonus('choice1', 'first'),
				bonus('choice2', 'second'),
				...more
			]
		});
		expect(of(mentor(el('extrachoice1', 'Diving')))).toEqual([
			[id(1), 'Swimming', 1, 'own'],
			[id(1), 'Diving', 1, 'first'],
			[id(1), 'Swimming', 1, 'second']
		]);
	});

	it('names a wireless bonus after its item, and leaves out what is not worn', () => {
		const gear = (...more: object[]) => ({
			n: 'gear',
			c: [
				el('guid', id(2)),
				el('rating', '3'),
				bonus('bonus', 'own'),
				bonus('wirelessbonus', 'online'),
				...more
			]
		});
		expect(of(gear(el('wirelesson', 'True')))).toEqual([
			[id(2), '', 3, 'own'],
			[`${id(2)}Wireless`, '', 3, 'online']
		]);
		expect(of(gear())).toHaveLength(1);
		expect(of(gear(el('equipped', 'False')))).toEqual([]);
	});

	it('adds the free levels of an adept power to those bought', () => {
		const power = (rating: string) => ({
			n: 'power',
			c: [
				el('guid', id(3)),
				el('name', 'Attribute Boost'),
				el('extra', 'AGI'),
				el('rating', rating),
				bonus('bonus', 'boost')
			]
		});
		const free = (uniqueName: string, type = 'AdeptPowerFreeLevels', improvedName = '') => ({
			type,
			uniqueName,
			improvedName: improvedName || 'Attribute Boost',
			rating: 2
		});
		const rating = (bought: string, ...saved: object[]) => of(power(bought), saved)[0]?.[2];
		expect(rating('1', free('AGI'))).toBe(3);
		expect(rating('0', free('AGI'), free('AGI'))).toBe(4);
		expect(rating('1', free('STR'), free('AGI', 'Text'), free('AGI', undefined, 'Kinesics'))).toBe(
			1
		);
		expect(rating('0', free('STR'))).toBeUndefined();
	});
});

describe('mergeImprovements', () => {
	it('keeps the saved ones of what is still owned, and adds those of what is new', () => {
		const id = (n: number) => `aaaaaaaa-0000-4000-8000-00000000040${n}`;
		const imp = (source: string, sourceName: string, more: object = {}) =>
			({ source, sourceName, enabled: true, type: 'Text', ...more }) as unknown as Improvement;
		const doc = { qualities: [{ id: id(1).toUpperCase() }, { id: id(2) }] } as unknown as Character;
		const names = (saved: Improvement[], collected: Improvement[], imported = [id(1)]) =>
			mergeImprovements(saved, collected, doc, new Set(imported)).map((i) => i.sourceName);
		// Its owner is here, gone, a metatype's record, or no item at all.
		expect(
			names(
				[
					imp('Quality', id(1)),
					imp('Quality', id(9)),
					imp('Metatype', id(8)),
					imp('Skill', 'Pistols'),
					imp('Custom', 'mine'),
					imp('Quality', id(1), { custom: true })
				],
				[]
			)
		).toEqual([id(1), id(8), 'Pistols']);
		// Added since, the document's own, or already among the saved ones.
		const collected = [
			imp('Quality', id(1)),
			imp('Quality', id(2)),
			imp('Quality', id(9)),
			imp('Custom', 'mine'),
			imp('Quality', 'also mine', { custom: true }),
			imp('BurnedEdge', 'edge'),
			imp('Spell', 'armor', { uniqueName: 'sustained' })
		];
		const own = ['mine', 'also mine', 'edge', 'armor'];
		expect(names([], collected)).toEqual([id(2), ...own]);
		expect(names([], collected, [])).toEqual(own);
	});

	it('follows what is equipped now, for gear and armor from the file', () => {
		const id = (n: number) => `aaaaaaaa-0000-4000-8000-00000000010${n}`;
		const imp = (source: string, sourceName: string, enabled = true) =>
			({ source, sourceName, enabled, type: 'Text' }) as unknown as Improvement;
		const item = (n: number, equipped: boolean) => ({ id: id(n), equipped, wirelessOn: true });
		const doc = (armor: boolean, mask: boolean) =>
			({
				armor: [{ ...item(1, armor), mods: [item(2, true)] }],
				gear: [item(3, mask)]
			}) as unknown as Character;
		const saved = [
			imp('Armor', id(1)),
			imp('Armor', `${id(1)}Wireless`),
			imp('ArmorMod', id(2)),
			imp('Gear', id(3), false),
			imp('Quality', id(4))
		];
		const all = { ...doc(true, true), qualities: [{ id: id(4) }] } as unknown as Character;
		const on = (d: Character) =>
			mergeImprovements(saved, [], { ...all, ...d }, itemIds(all)).map((i) => i.enabled);
		expect(on(doc(true, false))).toEqual([true, true, true, false, true]);
		expect(on(doc(false, true))).toEqual([false, false, false, true, true]);
	});

	it.skipIf(!have)('adds the wireless bonus of an imported item once its wireless is on', () => {
		const base: Record<string, string> = {};
		for (const f of readdirSync(DATA))
			if (f.endsWith('.xml')) base[f] = readFileSync(join(DATA, f), 'utf8');
		const rules = new RulesIndex(compileRuleset({ base }).bundle);
		const suit = 'aaaaaaaa-0000-4000-8000-000000000201';
		const file = (wirelessOn: string, improvements: string) => `<character>
			<appversion>5.225.999</appversion><name>Test</name><metatype>Human</metatype>
			<buildmethod>Priority</buildmethod><created>True</created>
			<armors><armor>
				<guid>${suit}</guid><name>Chameleon Suit</name><category>Armor</category>
				<equipped>True</equipped><wirelesson>${wirelessOn}</wirelesson>
				<wirelessbonus><specificskill><name>Sneaking</name><bonus>2</bonus></specificskill></wirelessbonus>
			</armor></armors>
			<improvements>${improvements}</improvements>
		</character>`;
		const saved = `<improvement>
			<improvedname>Sneaking</improvedname><sourcename>${suit}Wireless</sourcename><val>2</val>
			<rating>1</rating><improvementttype>Skill</improvementttype>
			<improvementsource>Armor</improvementsource><enabled>1</enabled></improvement>`;
		const dice = (r: ReturnType<typeof importChum5>, change: object) => {
			const doc = { ...r.character, armor: [{ ...r.character.armor[0]!, ...change }] };
			return mergeImprovements(
				r.savedImprovements,
				collectImprovements(doc, rules).improvements,
				doc,
				itemIds(r.character)
			)
				.filter((i) => i.type === 'Skill' && i.enabled)
				.map((i) => [i.sourceName, i.value]);
		};
		const bonus = [[`${suit}Wireless`, 2]];
		const off = importChum5(file('False', ''), { rules });
		expect(dice(off, {})).toEqual([]);
		expect(dice(off, { wirelessOn: true })).toEqual(bonus);
		expect(dice(off, { wirelessOn: true, equipped: false })).toEqual([]);

		const on = importChum5(file('True', saved), { rules });
		expect(on.report.improvements).toMatchObject({ saved: 1, matched: 1, extra: [] });
		expect(dice(on, {})).toEqual(bonus);
		expect(dice(on, { wirelessOn: false })).toEqual([]);
		// It goes with the item.
		const gone = { ...on.character, armor: [] };
		expect(mergeImprovements(on.savedImprovements, [], gone, itemIds(on.character))).toEqual([]);
	});

	it.skipIf(!have)('changes nothing on the sample characters as they were saved', () => {
		const changed: string[] = [];
		for (const file of readdirSync(CHARACTERS).filter((f) => f.endsWith('.chum5'))) {
			const { character, savedImprovements } = importChum5(
				new Uint8Array(readFileSync(join(CHARACTERS, file)))
			);
			const merged = mergeImprovements(savedImprovements, [], character, itemIds(character));
			const on = (l: Improvement[]) => new Set(l.filter((i) => i.enabled).map(name));
			const name = (i: Improvement) => `${i.source} ${i.sourceName} ${i.type}`;
			const after = on(merged);
			for (const i of savedImprovements)
				if (
					!i.custom &&
					i.enabled &&
					merged.some((m) => name(m) === name(i)) &&
					!after.has(name(i))
				)
					changed.push(`${file}: ${i.type}`);
			const before = on(savedImprovements);
			for (const n of after) if (!before.has(n)) changed.push(`${file}: ${n}`);
		}
		// Chummer leaves an armor mod's bonus on when its armor is unequipped (see itemStates).
		expect(changed).toEqual(['Mittens Chargen.chum5: FireArmor']);
	});

	it('merges saved improvements with those of items added after an import', () => {
		const doc = {
			gear: [{ id: 'aaaaaaaa-0000-4000-8000-000000000001' }, { id: 'new-item' }]
		} as unknown as Character;
		const imp = (sourceName: string) =>
			({ sourceName, type: 'Text', improvedName: sourceName }) as unknown as Improvement;
		const gone = 'bbbbbbbb-0000-4000-8000-000000000002';
		const merged = mergeImprovements(
			[imp('aaaaaaaa-0000-4000-8000-000000000001'), imp(gone), imp('Metatype')],
			[imp('aaaaaaaa-0000-4000-8000-000000000001'), imp('new-item')],
			doc,
			new Set(['aaaaaaaa-0000-4000-8000-000000000001', gone])
		);
		expect(merged.map((i) => i.sourceName)).toEqual([
			'aaaaaaaa-0000-4000-8000-000000000001',
			'Metatype',
			'new-item'
		]);
		expect(mergeImprovements([], [imp('new-item')], doc, new Set())).toEqual([]);
		// Custom improvements always come from the document, never from the import.
		const custom = (sourceName: string): Improvement => ({
			...imp(sourceName),
			source: 'Custom',
			custom: true
		});
		expect(
			mergeImprovements(
				[custom('c-1')],
				[custom('c-1'), imp('aaaaaaaa-0000-4000-8000-000000000001')],
				doc,
				new Set(['aaaaaaaa-0000-4000-8000-000000000001'])
			)
		).toEqual([custom('c-1')]);
		// Edge burned before the import and since adds up.
		const burned = { ...imp(''), source: 'BurnedEdge' } as Improvement;
		expect(mergeImprovements([burned], [burned], doc, new Set())).toEqual([burned, burned]);
	});

	it.skipIf(!have)(
		"keeps SCSi's hardwire skills unrated, as Chummer does with the save's improvements",
		() => {
			const base: Record<string, string> = {};
			for (const f of readdirSync(DATA))
				if (f.endsWith('.xml')) base[f] = readFileSync(join(DATA, f), 'utf8');
			const rules = new RulesIndex(compileRuleset({ base }).bundle);
			const bytes = new Uint8Array(readFileSync(join(CHARACTERS, 'SCSi.chum5')));
			const { character, savedImprovements } = importChum5(bytes, { rules });
			const collected = collectImprovements(character, rules).improvements;
			const hacking = (improvements: Improvement[]) =>
				buildSheet(character, { rules, improvements }).skills.find((s) => s.name === 'Hacking');
			// Saved by Chummer 5.202 with no Hardwire improvements for its Active Hardwires.
			const merged = mergeImprovements(savedImprovements, collected, character, itemIds(character));
			expect(merged.some((i) => i.type === 'Hardwire')).toBe(false);
			expect(hacking(merged)).toMatchObject({ rating: 0, pool: 7 });
			expect(hacking(collected)).toMatchObject({ rating: 6, pool: 14 });
		}
	);
});
