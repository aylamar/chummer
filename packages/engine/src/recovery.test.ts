// SPDX-License-Identifier: GPL-3.0-or-later
// Dice to recover from damage (Character.cs: StunCMNaturalRecovery, PhysicalCMNaturalRecovery).
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { parseCharacter, type CharacterInput } from './character.ts';
import type { ImprovementType } from './improvement-types.ts';
import { collectImprovements } from './collect.ts';
import { buildSheet } from './sheet.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe.skipIf(!haveCharacters)('recovery pools', () => {
	const rules = new RulesIndex(dataBundle());
	const pools = (o: Partial<CharacterInput>, more: ImprovementType[] = []) => {
		const doc = parseCharacter({
			schemaVersion: 1,
			buildMethod: 'Karma',
			metatype: { name: 'Human', category: 'Metahuman' },
			created: true,
			attributes: { BOD: { base: 2, karma: 0 }, WIL: { base: 3, karma: 0 } },
			...o
		});
		const { improvements } = collectImprovements(doc, rules);
		// As the bonuses addesstostuncmrecovery and addesstophysicalcmrecovery add them.
		const added = more.map((type) => ({ ...improvements[0]!, type, value: 0 }));
		return buildSheet(doc, { rules, improvements: [...improvements, ...added] });
	};
	const quality = (name: string) => ({ id: name, sourceId: '', name });

	it('is Body + Willpower for Stun and twice Body for Physical, wounded or not', () => {
		const healthy = pools({}).recovery;
		const hurt = pools({ condition: { physical: 6, stun: 6, edge: 0 } });
		expect(hurt.derived.woundModifier).toBe(-4);
		expect(hurt.recovery).toEqual(healthy);
		const { attributes } = hurt;
		const at = (a: string) => attributes.find((x) => x.abbrev === a)!.totalValue;
		expect(healthy).toEqual({ stun: at('BOD') + at('WIL'), physical: 2 * at('BOD') });
	});

	it('adds Quick Healer, and Essence where something says so', () => {
		const { stun, physical } = pools({}).recovery;
		expect(pools({ qualities: [quality('Quick Healer')] }).recovery).toEqual({
			stun: stun + 2,
			physical: physical + 2
		});
		expect(
			pools({ qualities: [quality('Quick Healer')] }, [
				'AddESStoStunCMRecovery',
				'AddESStoPhysicalCMRecovery'
			]).recovery
		).toEqual({ stun: stun + 8, physical: physical + 8 });
	});

	it('uses Software + Depth for an A.I., whose Matrix damage does not heal', () => {
		const ai = pools({
			metatype: { name: 'E-Ghost', category: 'A.I.' },
			ai: true,
			depEnabled: true,
			attributes: { DEP: { base: 3, karma: 0 } },
			skills: [{ sourceId: '', name: 'Software', base: 3, karma: 0, specializations: [] }]
		});
		const software = ai.skills.find((s) => s.name === 'Software')!;
		const dep = [...ai.attributes, ...ai.specialAttributes].find(
			(a) => a.abbrev === 'DEP'
		)!.totalValue;
		expect(ai.recovery).toEqual({ stun: 0, physical: software.rating + dep });
		expect(dep).toBeGreaterThan(0);
	});
});
