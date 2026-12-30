// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { DataRecord, RulesBundle } from '@chummer/data';
import { describe, expect, it } from 'vitest';
import { chum5Text, importChum5, ImportError } from './import.ts';
import { MAX_INT } from './xml.ts';
import { RulesIndex } from './link.ts';

// A synthetic character in the .chum5 layout, written for these tests.
const CHARACTER = `\uFEFF<?xml version="1.0" encoding="utf-8"?>
<character>
  <createdversion>5.200.0</createdversion>
  <appversion>5.198.0</appversion>
  <settings>default.xml</settings>
  <metatype>Ork</metatype>
  <metatypeid>11111111-0000-0000-0000-000000000001</metatypeid>
  <metavariant>Hobgoblin</metavariant>
  <metatypecategory>Metahuman</metatypecategory>
  <prioritymetatype>D,1</prioritymetatype>
  <priorityattributes>A,4</priorityattributes>
  <priorityspecial>B,3</priorityspecial>
  <priorityskills>C,2</priorityskills>
  <priorityresources>E,0</priorityresources>
  <prioritytalent>Adept</prioritytalent>
  <priorityskills><priorityskill>Pistols</priorityskill></priorityskills>
  <name>Rook Tester</name>
  <alias>Rook</alias>
  <created>True</created>
  <essenceatspecialstart>5.5</essenceatspecialstart>
  <buildmethod>Priority</buildmethod>
  <magenabled>True</magenabled>
  <adept>True</adept>
  <physicalcmfilled>2</physicalcmfilled>
  <stuncmfilled>1</stuncmfilled>
  <streetcred>2</streetcred>
  <sources><source>SR5</source><source>XX9</source></sources>
  <customdatadirectorynames><directoryname>My Pack</directoryname></customdatadirectorynames>
  <attributes>
    <attribute><name>BOD</name><base>3</base><karma>1</karma></attribute>
    <attribute><name>BOD</name><base>9</base><karma>9</karma></attribute>
    <attribute><name>XYZ</name><base>1</base></attribute>
  </attributes>
  <newskills>
    <skills>
      <skill><guid>a0000000-0000-0000-0000-000000000001</guid><suid>22222222-0000-0000-0000-000000000001</suid><isknowledge>False</isknowledge><base>4</base><karma>1</karma>
        <specs><spec><name>Revolvers</name><free>True</free></spec></specs></skill>
      <skill><guid>a0000000-0000-0000-0000-000000000002</guid><suid>22222222-0000-0000-0000-000000000002</suid><isknowledge>False</isknowledge><base>2</base><specific>Elektro-Netz</specific></skill>
      <skill><guid>a0000000-0000-0000-0000-000000000003</guid><suid>22222222-0000-0000-0000-000000000099</suid><isknowledge>False</isknowledge><base>1</base></skill>
      <skill><guid>a0000000-0000-0000-0000-000000000004</guid><suid>00000000-0000-0000-0000-000000000000</suid><isknowledge>True</isknowledge><name>Seattle Gangs</name><type>Street</type><base>3</base></skill>
    </skills>
    <knoskills>
      <skill><guid>a0000000-0000-0000-0000-000000000005</guid><suid>00000000-0000-0000-0000-000000000000</suid><name>Japanese</name><type>Language</type></skill>
    </knoskills>
    <groups><group><name>Firearms</name><base>1</base><karma>0</karma></group></groups>
  </newskills>
  <qualities>
    <quality><guid>b0000000-0000-0000-0000-000000000001</guid><name>Adept</name><qualitytype>Positive</qualitytype><qualitysource>Metatype</qualitysource><source>SR5</source></quality>
    <quality><guid>b0000000-0000-0000-0000-000000000002</guid><name>Lost Quality</name><qualitytype>Weird</qualitytype><qualitysource>Selected</qualitysource><contributetolimit>False</contributetolimit></quality>
    <quality><guid>b0000000-0000-0000-0000-000000000003</guid><name>Wanted</name><qualitytype>Negative</qualitytype><qualitysource>Improvement</qualitysource><bp>0</bp><contributetolimit>False</contributetolimit></quality>
    <quality><guid>b0000000-0000-0000-0000-000000000004</guid><name>Allergy</name><qualitytype>Negative</qualitytype><qualitysource>Improvement</qualitysource><bp>-10</bp></quality>
  </qualities>
  <powers><power><guid>c0000000-0000-0000-0000-000000000001</guid><name>Improved Reflexes</name><rating>2</rating><discounted>True</discounted></power></powers>
  <spells><spell><guid>c0000000-0000-0000-0000-000000000002</guid><name>Stunbolt</name><limited>True</limited></spell></spells>
  <critterpowers><critterpower><guid>c0000000-0000-0000-0000-000000000003</guid><name>Claws</name><counttowardslimit>False</counttowardslimit></critterpower></critterpowers>
  <martialarts><martialart><guid>c0000000-0000-0000-0000-000000000004</guid><name>Krav Maga</name>
    <martialarttechniques><martialarttechnique><guid>c0000000-0000-0000-0000-000000000005</guid><name>Disarm</name></martialarttechnique></martialarttechniques></martialart></martialarts>
  <metamagics><metamagic><guid>c0000000-0000-0000-0000-000000000006</guid><name>Overclocking</name><improvementsource>Echo</improvementsource><grade>1</grade></metamagic></metamagics>
  <initiationgrades><initiationgrade><guid>c0000000-0000-0000-0000-000000000007</guid><grade>1</grade><res>True</res></initiationgrade></initiationgrades>
  <tradition><name>Hermetic</name><id>33333333-0000-0000-0000-000000000001</id><traditiontype>MAG</traditiontype><spiritcombat>Fire</spiritcombat></tradition>
  <mentorspirits><mentorspirit><guid>c0000000-0000-0000-0000-000000000008</guid><name>Dragonslayer</name><extrachoice1>A</extrachoice1></mentorspirit></mentorspirits>
  <spirits><spirit><guid>c0000000-0000-0000-0000-000000000009</guid><name>Spirit of Fire</name><type>Spirit</type><force>4</force><services>2</services></spirit></spirits>
  <foci><focus><guid>c0000000-0000-0000-0000-000000000002</guid><gearid>D0000000-0000-0000-0000-000000000003</gearid></focus></foci>
  <stackedfoci><stackedfocus><guid>c0000000-0000-0000-0000-000000000010</guid><gearid>d0000000-0000-0000-0000-000000000003</gearid><bonded>True</bonded><gears><gear><guid>d0000000-0000-0000-0000-000000000003</guid><name>Power Focus</name></gear></gears></stackedfocus></stackedfoci>
  <armors><armor><guid>d0000000-0000-0000-0000-000000000001</guid><name>Armor Jacket</name><armor>12</armor><equipped>True</equipped>
    <armormods><armormod><guid>d0000000-0000-0000-0000-000000000002</guid><name>Fire Resistance</name><rating>2</rating></armormod></armormods></armor></armors>
  <gears><gear><guid>d0000000-0000-0000-0000-000000000003</guid><name>Commlink</name><rating>3</rating><qty>1</qty>
    <attributearray>4,3,2,1</attributearray><attack>2</attack><sleaze>3</sleaze><dataprocessing>4</dataprocessing><firewall>1</firewall><overclocked>Sleaze</overclocked><matrixcmfilled>2</matrixcmfilled><active>True</active><homenode>False</homenode>
    <children><gear><guid>d0000000-0000-0000-0000-000000000004</guid><name>Sim Module</name><includedinparent>True</includedinparent></gear></children></gear></gears>
  <weapons><weapon><guid>d0000000-0000-0000-0000-000000000005</guid><name>Ares Predator V</name><cyberware>False</cyberware>
    <accessories><accessory><guid>d0000000-0000-0000-0000-000000000006</guid><name>Smartgun System</name><mount>Internal</mount><included>True</included></accessory></accessories>
    <underbarrel><weapon><guid>d0000000-0000-0000-0000-000000000007</guid><name>Taser</name></weapon></underbarrel></weapon></weapons>
  <cyberwares><cyberware><sourceid>44444444-0000-0000-0000-000000000001</sourceid><guid>d0000000-0000-0000-0000-000000000008</guid><name>Reflex Recorder (Skill)</name><improvementsource>Cyberware</improvementsource><grade>Alphaware</grade><rating>1</rating>
    <children><cyberware><guid>d0000000-0000-0000-0000-000000000009</guid><name>Datajack</name><improvementsource>Cyberware</improvementsource><parentid>x</parentid></cyberware></children></cyberware>
    <cyberware><guid>d0000000-0000-0000-0000-000000000010</guid><name>Muscle Toner</name><improvementsource>Bioware</improvementsource><str>5</str></cyberware></cyberwares>
  <vehicles><vehicle><guid>e0000000-0000-0000-0000-000000000001</guid><name>Bike</name><physicalcmfilled>1</physicalcmfilled>
    <mods><mod><guid>e0000000-0000-0000-0000-000000000002</guid><name>Drone Arm</name>
      <cyberwares><cyberware><guid>e0000000-0000-0000-0000-000000000003</guid><name>Shock Hand</name><improvementsource>Cyberware</improvementsource></cyberware></cyberwares></mod></mods>
    <weaponmounts><weaponmount><guid>e0000000-0000-0000-0000-000000000004</guid><name>Standard Mount</name>
      <weaponmountoptions><weaponmountoption><id>55555555-0000-0000-0000-000000000001</id><name>Fixed</name></weaponmountoption></weaponmountoptions>
      <weapons><weapon><guid>e0000000-0000-0000-0000-000000000005</guid><name>LMG</name></weapon></weapons></weaponmount></weaponmounts>
    <gears><gear><guid>e0000000-0000-0000-0000-000000000006</guid><name>Medkit</name></gear></gears></vehicle></vehicles>
  <drugs><drug><guid>e0000000-0000-0000-0000-000000000007</guid><name>Custom Brew</name><qty>2</qty>
    <drugcomponents><drugcomponent><guid>e0000000-0000-0000-0000-000000000008</guid><name>Kamikaze</name><level>1</level></drugcomponent></drugcomponents></drug></drugs>
  <gearlocations><location><guid>x</guid><name>Safehouse</name></location></gearlocations>
  <contacts><contact><guid>f0000000-0000-0000-0000-000000000001</guid><name>Fixer</name><connection>4</connection><loyalty>3</loyalty><type>Enemy</type><family>True</family></contact>
    <contact><name>No Guid</name><type>Strange</type></contact></contacts>
  <lifestyles><lifestyle><guid>f0000000-0000-0000-0000-000000000002</guid><name>Home</name><baselifestyle>Middle</baselifestyle><months>3</months>
    <lifestylequalities><lifestylequality><guid>f0000000-0000-0000-0000-000000000003</guid><name>Gym</name></lifestylequality></lifestylequalities></lifestyle></lifestyles>
  <expenses>
    <expense><guid>f0000000-0000-0000-0000-000000000004</guid><date>2070-01-01T00:00:00</date><amount>5</amount><reason>Run</reason><type>Karma</type><refund>False</refund>
      <undo><karmatype>ImproveSkill</karmatype><nuyentype>AddGear</nuyentype><objectid>a0000000-0000-0000-0000-000000000001</objectid><qty>0</qty><extra /></undo></expense>
    <expense><date>2070-01-02T00:00:00</date><amount>-100</amount><type>Nuyen</type><undo><karmatype>ImproveAttribute</karmatype><nuyentype>AddGear</nuyentype><objectid /></undo></expense>
    <expense><date>2070-01-03T00:00:00</date><amount>-2</amount><type>Karma</type><forcecareervisible>True</forcecareervisible><undo><karmatype>ManualSubtract</karmatype><nuyentype>AddCyberware</nuyentype><objectid /></undo></expense>
  </expenses>
  <calendar><week><guid>f0000000-0000-0000-0000-000000000005</guid><year>2070</year><week>3</week><notes>Hello</notes></week></calendar>
  <improvements>
    <improvement><improvedname>BOD</improvedname><sourcename>custom-1</sourcename><val>1</val><aug>1</aug><rating>1</rating><improvementttype>Attribute</improvementttype><improvementsource>Custom</improvementsource><custom>True</custom><customname>Lucky charm</customname><enabled>True</enabled><unique>charm</unique></improvement>
    <improvement><improvedname /><sourcename>c0000000-0000-0000-0000-000000000001</sourcename><val>1</val><rating>1</rating><improvementttype>NativeLanguageLimit</improvementttype><improvementsource>Power</improvementsource><custom>False</custom><enabled>True</enabled></improvement>
  </improvements>
  <limitmodifiers>
    <limitmodifier><guid>f0000000-0000-0000-0000-000000000006</guid><name>Formal wear</name><limit>Social</limit><bonus>1</bonus><condition>Parties</condition><candelete>True</candelete></limitmodifier>
    <limitmodifier><guid>f0000000-0000-0000-0000-000000000007</guid><name>Medkit</name><limit>Mental</limit><bonus>4</bonus><candelete>False</candelete></limitmodifier>
  </limitmodifiers>
  <sustainedobjects>
    <sustainedobject><linkedobject>C0000000-0000-0000-0000-000000000002</linkedobject><linkedobjecttype>Spell</linkedobjecttype><force>3</force><nethits>2</nethits><self>True</self></sustainedobject>
  </sustainedobjects>
</character>`;

const rec = (id: string, name: string, extra: DataRecord['node']['c'] = []): DataRecord => ({
	id,
	name,
	node: { n: 'x', c: [{ n: 'name', t: name }, ...(extra ?? [])] }
});

// A tiny ruleset with just enough records to link some items.
const BUNDLE: RulesBundle = {
	format: 1 as RulesBundle['format'],
	books: [{ id: 'b1', name: 'Core', code: 'SR5' }],
	enabledBooks: [],
	files: {
		'metatypes.xml': { metatypes: [rec('11111111-0000-0000-0000-000000000001', 'Ork')] },
		'skills.xml': {
			skills: [
				rec('22222222-0000-0000-0000-000000000001', 'Pistols'),
				rec('22222222-0000-0000-0000-000000000002', 'Exotic Ranged Weapon')
			],
			knowledgeskills: []
		},
		'qualities.xml': {
			qualities: [
				rec('66666666-0000-0000-0000-000000000001', 'Adept', [{ n: 'onlyprioritygiven' }])
			]
		},
		'powers.xml': { powers: [rec('77777777-0000-0000-0000-000000000001', 'Improved Reflexes')] },
		'cyberware.xml': { cyberwares: [rec('44444444-0000-0000-0000-000000000002', 'Datajack')] },
		'traditions.xml': { traditions: [rec('33333333-0000-0000-0000-000000000001', 'Hermetic')] },
		'lifestyles.xml': { lifestyles: [rec('88888888-0000-0000-0000-000000000001', 'Medium')] }
	}
};

let n = 0;
const newId = () => `new-${++n}`;

describe('chum5Text', () => {
	it('reads plain XML, with or without a byte order mark', () => {
		expect(chum5Text('\uFEFF<character />')).toBe('<character />');
		const bytes = new TextEncoder().encode('\uFEFF<character />');
		expect(chum5Text(bytes)).toBe('<character />');
	});

	it('decompresses .chum5lz files', () => {
		const lz = readFileSync(resolve(import.meta.dirname, '../test-data/sample-sized.chum5lz'));
		expect(chum5Text(new Uint8Array(lz))).toContain('<name>Test Runner</name>');
	});

	it('refuses other files', () => {
		expect(() =>
			chum5Text(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))
		).toThrow(ImportError);
		expect(() => importChum5('<notcharacter />')).toThrow('no <character>');
		expect(() => importChum5('<character><oops></character>')).toThrow('not valid XML');
	});

	it('reads a contact whose connection is no number as 1', () => {
		const { character } = importChum5(
			'<character><buildmethod>Karma</buildmethod><contacts><contact><guid>z</guid><connection>x</connection></contact></contacts></character>'
		);
		expect(character.contacts).toMatchObject([{ connection: 1, loyalty: 1 }]);
	});
});

describe('importChum5', () => {
	const {
		character: c,
		report,
		savedImprovements
	} = importChum5(CHARACTER, {
		rules: BUNDLE,
		newId,
		fileName: 'test.chum5'
	});

	it('reads mugshots, skipping blank ones', () => {
		const xml = CHARACTER.replace(
			'</character>',
			'<mainmugshotindex>2</mainmugshotindex><mugshots><mugshot>iVBO\n Rw==</mugshot>' +
				'<mugshot /><mugshot>R0lGOA==</mugshot></mugshots></character>'
		);
		expect(importChum5(xml).mugshots).toEqual({ images: ['iVBORw==', 'R0lGOA=='], main: 1 });
		expect(importChum5(CHARACTER).mugshots).toEqual({ images: [], main: -1 });
	});

	it('reads identity, metatype, priorities and attributes', () => {
		expect(c.identity).toMatchObject({ name: 'Rook Tester', alias: 'Rook', primaryArm: 'Right' });
		expect(c.metatype).toEqual({
			sourceId: '11111111-0000-0000-0000-000000000001',
			name: 'Ork',
			category: 'Metahuman',
			metavariant: { sourceId: '', name: 'Hobgoblin' }
		});
		expect(c.priorities).toEqual({
			metatype: 'D',
			attributes: 'A',
			special: 'B',
			skills: 'C',
			resources: 'E',
			talent: 'Adept',
			talentSkills: ['Pistols']
		});
		expect(c.attributes).toEqual({ BOD: { base: 3, karma: 1 } });
		expect(c).toMatchObject({
			created: true,
			buildMethod: 'Priority',
			magEnabled: true,
			adept: true,
			condition: { physical: 2, stun: 1 },
			streetCred: 2,
			sources: ['SR5', 'XX9', 'custom:My Pack']
		});
	});

	it('reads skills, including exotic and old-style knowledge skills', () => {
		expect(c.skills).toEqual([
			{
				sourceId: '22222222-0000-0000-0000-000000000001',
				name: 'Pistols',
				base: 4,
				karma: 1,
				specializations: [{ name: 'Revolvers', free: true, expertise: false }]
			},
			{
				sourceId: '22222222-0000-0000-0000-000000000002',
				name: 'Exotic Ranged Weapon (Electro-Net)',
				base: 2,
				karma: 0,
				specializations: []
			},
			{
				sourceId: '22222222-0000-0000-0000-000000000099',
				name: '22222222-0000-0000-0000-000000000099',
				base: 1,
				karma: 0,
				specializations: []
			}
		]);
		expect(c.knowledgeSkills.map((k) => [k.name, k.type, k.native])).toEqual([
			['Seattle Gangs', 'Street', false],
			['Japanese', 'Language', true]
		]);
		expect(c.skillGroups).toEqual([{ name: 'Firearms', base: 1, karma: 0 }]);
	});

	it('reads qualities and magic', () => {
		expect(c.qualities.map((q) => [q.name, q.type, q.origin, q.contributesToLimit])).toEqual([
			['Adept', 'Positive', 'Heritage', true],
			['Lost Quality', 'Positive', 'Selected', false],
			['Wanted', 'Negative', 'Improvement', false],
			['Allergy', 'Negative', 'Improvement', true]
		]);
		expect(c.essenceAtSpecialStart).toBe(5.5);
		// An item's quality saved with a BP of 0 is free; one with its karma counts.
		expect(c.qualities.map((q) => q.free)).toEqual([false, false, true, false]);
		expect(c.powers[0]).toMatchObject({
			name: 'Improved Reflexes',
			rating: 2,
			discountedAdeptWay: true
		});
		expect(c.spells[0]).toMatchObject({ name: 'Stunbolt', limited: true });
		expect(c.critterPowers[0]).toMatchObject({ name: 'Claws', free: true });
		expect(c.martialArts[0]!.techniques[0]!.name).toBe('Disarm');
		expect(c.metamagics[0]).toMatchObject({ kind: 'Echo', grade: 1 });
		expect(c.initiationGrades[0]).toMatchObject({ grade: 1, technomancer: true });
		expect(c.tradition).toMatchObject({
			name: 'Hermetic',
			spirits: { combat: 'Fire' },
			stream: false
		});
		expect(c.mentorSpirits[0]!.choices).toEqual({ extra1: 'A' });
		expect(c.spirits[0]).toMatchObject({ name: 'Spirit of Fire', force: 4, services: 2 });
		expect(c.foci[0]).toEqual({
			gearId: 'd0000000-0000-0000-0000-000000000003',
			target: 'c0000000-0000-0000-0000-000000000002'
		});
		expect(c.stackedFoci[0]!.gearIds).toEqual(['d0000000-0000-0000-0000-000000000003']);
	});

	it('reads equipment with everything nested in it', () => {
		expect(c.armor[0]!.mods[0]).toMatchObject({ name: 'Fire Resistance', rating: 2 });
		expect(c.gear[0]!.children[0]).toMatchObject({ name: 'Sim Module', includedInParent: true });
		expect(c.gear[0]).toMatchObject({
			matrixAttributes: { attack: '2', sleaze: '3', dataProcessing: '4', firewall: '1' },
			overclocked: 'sleaze',
			matrixCMFilled: 2,
			activeCommlink: true
		});
		expect(c.gear[0]!.homeNode).toBeUndefined();
		expect(c.weapons[0]!.accessories[0]).toMatchObject({
			mount: 'Internal',
			includedInParent: true
		});
		expect(c.weapons[0]!.underbarrel[0]!.name).toBe('Taser');
		expect(c.cyberware[0]).toMatchObject({
			name: 'Reflex Recorder',
			grade: 'Alphaware',
			rating: 1
		});
		expect(c.cyberware[0]!.children[0]).toMatchObject({ name: 'Datajack', includedInParent: true });
		expect(c.cyberware[1]).toMatchObject({ kind: 'Bioware', limbStrength: 5 });
		const v = c.vehicles[0]!;
		expect(v.physicalCMFilled).toBe(1);
		expect(v.mods[0]!.cyberware[0]!.name).toBe('Shock Hand');
		expect(v.weaponMounts[0]!.options).toEqual([
			{ sourceId: '55555555-0000-0000-0000-000000000001', name: 'Fixed' }
		]);
		expect(v.weaponMounts[0]!.weapons[0]!.name).toBe('LMG');
		expect(v.gear[0]!.name).toBe('Medkit');
		expect(c.drugs[0]).toMatchObject({ qty: 2, components: [{ name: 'Kamikaze', level: 1 }] });
		expect(c.locations.gear).toEqual(['Safehouse']);
	});

	it('puts loaded rounds into weapon clips, new and old style', () => {
		const gear = (id: string, name: string, qty: number) =>
			`<gear><guid>${id}</guid><name>${name}</name><qty>${qty}</qty></gear>`;
		const xml = `<character><buildmethod>Karma</buildmethod>
			<gears>${gear('aaaaaaaa-0000-0000-0000-000000000001', 'Ammo: APDS', 12)}${gear('aaaaaaaa-0000-0000-0000-000000000002', 'Ammo: Regular Ammo', 30)}</gears>
			<weapons>
				<weapon><guid>bbbbbbbb-0000-0000-0000-000000000001</guid><name>Ares Predator V</name><activeammoslot>1</activeammoslot>
					<clips><clip><count>12</count><location>loaded</location><id>aaaaaaaa-0000-0000-0000-000000000001</id></clip></clips></weapon>
				<weapon><guid>bbbbbbbb-0000-0000-0000-000000000002</guid><name>Ares Alpha</name>
					<ammoremaining>20</ammoremaining><ammoloaded>aaaaaaaa-0000-0000-0000-000000000002</ammoloaded></weapon>
			</weapons></character>`;
		const c = importChum5(xml).character;
		// New style: the loaded gear moves out of the gear list into the clip.
		expect(c.weapons[0]!.clips).toEqual([
			expect.objectContaining({
				rounds: 12,
				ammo: expect.objectContaining({ name: 'Ammo: APDS', qty: 12 })
			})
		]);
		expect(c.gear.map((g) => g.name)).toEqual(['Ammo: Regular Ammo']);
		// Old style: the clip copies the stock it was loaded from.
		expect(c.weapons[1]!.clips[0]).toMatchObject({
			rounds: 20,
			ammo: { name: 'Ammo: Regular Ammo', qty: 20 }
		});
		expect(c.gear[0]!.qty).toBe(30);
	});

	it('reads contacts, lifestyles, expenses, the calendar and custom improvements', () => {
		expect(c.contacts[0]).toMatchObject({
			name: 'Fixer',
			connection: 4,
			type: 'Enemy',
			family: true
		});
		expect(c.contacts[1]).toMatchObject({ id: expect.stringMatching(/^new-/), type: 'Contact' });
		expect(c.lifestyles[0]).toMatchObject({
			name: 'Home',
			baseLifestyle: 'Medium',
			months: 3,
			sourceId: '88888888-0000-0000-0000-000000000001'
		});
		expect(c.expenses[0]).toMatchObject({
			amount: 5,
			type: 'Karma',
			undo: { kind: 'ImproveSkill', objectId: 'a0000000-0000-0000-0000-000000000001', qty: 0 }
		});
		expect(c.expenses[1]).toMatchObject({ type: 'Nuyen', undo: undefined });
		// Entries added by hand can be undone and edited after an import, as in Chummer.
		expect(c.expenses[2]).toMatchObject({
			amount: -2,
			forceCareerVisible: true,
			undo: { kind: 'ManualSubtract', objectId: '' }
		});
		expect(c.calendar[0]).toMatchObject({ year: 2070, week: 3, notes: 'Hello' });
		expect(c.customImprovements).toEqual([
			expect.objectContaining({
				type: 'Attribute',
				improvedName: 'BOD',
				name: 'Lucky charm',
				uniqueName: 'charm'
			})
		]);
		expect(savedImprovements).toHaveLength(2);
		expect(c.limitModifiers).toEqual([
			{
				id: 'f0000000-0000-0000-0000-000000000006',
				name: 'Formal wear',
				limit: 'Social',
				bonus: 1,
				condition: 'Parties',
				notes: undefined
			}
		]);
		expect(c.sustained).toMatchObject([
			{
				kind: 'Spell',
				objectId: 'c0000000-0000-0000-0000-000000000002',
				force: 3,
				netHits: 2,
				self: true
			}
		]);
	});

	it('links what the ruleset has and keeps the rest as snapshots', () => {
		expect(c.cyberware[0]!.children[0]!.sourceId).toBe('44444444-0000-0000-0000-000000000002');
		const lost = c.qualities[1]!;
		expect(lost.snapshot).toMatchObject({ n: 'quality' });
		expect(report.unmatched.map((u) => `${u.kind}:${u.name}`)).toContain('quality:Lost Quality');
		expect(report.unmatched.map((u) => `${u.kind}:${u.name}`)).toContain(
			'skill:22222222-0000-0000-0000-000000000099'
		);
		expect(report.matchedById).toBeGreaterThan(0);
		expect(report.matchedByName).toBeGreaterThan(0);
	});

	it('reports books, custom data, upgrades and counts', () => {
		expect(report.name).toBe('Rook');
		expect(report.appVersion).toBe('5.198.0');
		expect(report.missingBooks).toEqual(['XX9']);
		expect(report.customData).toEqual(['My Pack']);
		expect(report.upgrades.changes).toEqual(
			expect.arrayContaining([
				'Lifestyle Home: base lifestyle Middle is now Medium',
				'Skill Exotic Ranged Weapon (Elektro-Netz) renamed Exotic Ranged Weapon (Electro-Net)',
				'Quality Adept now comes from the priority (Heritage)',
				'Language Japanese marked as a native language'
			])
		);
		expect(report.counts).toMatchObject({ qualities: 4, cyberware: 4, weapons: 3, gear: 3 });
		expect(
			report.warnings.filter((w) => w.startsWith('Read ')),
			report.warnings.join()
		).toEqual([]);
		expect(report.warnings).toContain(
			'Skill 22222222-0000-0000-0000-000000000099 is not in the ruleset'
		);
	});

	it('imports without a ruleset', () => {
		const r = importChum5(CHARACTER, { newId });
		expect(r.report.unmatched).toEqual([]);
		expect(r.report.missingBooks).toEqual([]);
		expect(r.character.skills[0]!.name).toBe('22222222-0000-0000-0000-000000000001');
		expect(
			importChum5(CHARACTER, { rules: new RulesIndex(BUNDLE), newId }).report.missingBooks
		).toEqual(['XX9']);
	});

	it('cuts absurd numbers, so that levels can be counted through', () => {
		const xml = CHARACTER.replace(
			'<base>3</base><karma>1</karma>',
			'<base>9000000000000000</base><karma>-1e300</karma>'
		);
		const { character } = importChum5(xml, { newId });
		expect(character.attributes.BOD).toMatchObject({ base: MAX_INT, karma: -MAX_INT });
	});
});
