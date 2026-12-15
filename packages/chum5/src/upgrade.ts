// SPDX-License-Identifier: GPL-3.0-or-later
// Upgrades for files saved by older Chummer versions (5.183 and later). Only the checks that change
// a choice are ported: the rest fix cached values or improvements, which the engine recomputes.
import type { CharacterInput, Cyberware } from '@chummer/engine';
import type { RulesIndex } from './link.ts';

/** Chummer's ValueVersion: major.minor.build. */
export type Version = readonly [number, number, number];

export function parseVersion(s: string | undefined): Version {
	const parts = (s ?? '').split('.').map((p) => parseInt(p, 10));
	return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

export function compareVersion(a: Version, b: Version): number {
	for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
	return 0;
}

const atMost = (v: Version, ...b: [number, number, number]) => compareVersion(v, b) <= 0;
const below = (v: Version, ...b: [number, number, number]) => compareVersion(v, b) < 0;

/**
 * Text fixes before parsing.
 * Port of Character.cs: LoadCoreAsync ("Check for typo in Corrupter quality and correct it").
 */
export function upgradeXmlText(xml: string, version: Version): string {
	if (below(version, 5, 188, 34) && xml.includes('Corruptor'))
		return xml.replaceAll('Corruptor', 'Corrupter');
	return xml;
}

export interface UpgradeNotes {
	/** What was changed. */
	changes: string[];
	/** Items whose bonus needs a choice the old version never asked for. */
	needsChoice: string[];
}

/** Upgrades on the mapped document. Each cites the Chummer method it comes from. */
export function upgradeDocument(
	doc: CharacterInput,
	version: Version,
	rules: RulesIndex | undefined,
	native: { languageLimit: number }
): UpgradeNotes {
	const notes: UpgradeNotes = { changes: [], needsChoice: [] };

	// Port of Lifestyle.cs: Load ("Middle" was renamed "Medium"). Applies to every version.
	for (const l of doc.lifestyles ?? [])
		if (l.baseLifestyle === 'Middle') {
			l.baseLifestyle = 'Medium';
			notes.changes.push(`Lifestyle ${l.name}: base lifestyle Middle is now Medium`);
		}

	// Port of ExoticSkill.cs: Load (German names of two exotic weapons).
	if (below(version, 5, 255, 949))
		for (const s of doc.skills ?? []) {
			const fixed = s.name
				.replace('(Elektro-Netz)', '(Electro-Net)')
				.replace('(Elektro-Angel)', '(Electro-Fishing Rod)');
			if (fixed !== s.name) {
				notes.changes.push(`Skill ${s.name} renamed ${fixed}`);
				s.name = fixed;
			}
		}

	// Port of Cyberware.cs: Load (mis-formatted name of Reflex Recorder).
	if (atMost(version, 5, 198, 31)) {
		const walk = (items: readonly Cyberware[]) => {
			for (const c of items) {
				if (
					c.name === 'Reflex Recorder (Skill)' &&
					!rules?.find(c.kind === 'Bioware' ? 'bioware' : 'cyberware', '', c.name)
				) {
					c.name = 'Reflex Recorder';
					notes.changes.push('Reflex Recorder (Skill) renamed Reflex Recorder');
				}
				walk(c.children);
			}
		};
		walk((doc.cyberware ?? []) as Cyberware[]);
	}

	// Port of Quality.cs: Load ("Legacy shim for priority-given qualities").
	if (
		atMost(version, 5, 212, 71) &&
		(doc.buildMethod === 'Priority' || doc.buildMethod === 'SumtoTen')
	)
		for (const q of doc.qualities ?? []) {
			if (q.origin !== 'Metatype') continue;
			const record = rules?.find('quality', q.sourceId ?? '', q.name);
			if (record?.node.c?.some((c) => c.n === 'onlyprioritygiven')) {
				q.origin = 'Heritage';
				notes.changes.push(`Quality ${q.name} now comes from the priority (Heritage)`);
			}
		}

	// Port of KnowledgeSkill.cs: Load and SkillsSection.cs: LoadCoreAsync (native languages).
	if (atMost(version, 5, 212, 72)) {
		const skills = doc.knowledgeSkills ?? [];
		for (const k of skills) {
			if (k.native || k.type !== 'Language') continue;
			if ((k.karma ?? 0) !== 0 || (k.base ?? 0) !== 0) continue;
			if (skills.filter((x) => x.native).length < 1 + native.languageLimit) {
				k.native = true;
				notes.changes.push(`Language ${k.name} marked as a native language`);
			}
		}
		if (doc.created && !skills.some((k) => k.native)) {
			// CHUMMER: Chummer adds English as the native language of created characters that have none.
			notes.changes.push('Added English as the native language');
			doc.knowledgeSkills = [
				...skills,
				{
					id: 'native-english',
					sourceId: '',
					name: 'English',
					type: 'Language',
					native: true
				}
			];
		}
	}

	// Port of Character.cs: LoadCoreAsync (qualities and powers whose bonus now asks for a choice).
	for (const q of doc.qualities ?? []) {
		if (atMost(version, 5, 212, 43) && q.name === 'Inspired' && q.source === 'SASS')
			notes.needsChoice.push('Inspired: pick a specialization');
		if (atMost(version, 5, 212, 56) && q.name === 'Chain Breaker')
			notes.needsChoice.push('Chain Breaker: pick two spirit types');
	}
	if (atMost(version, 5, 198, 26))
		for (const p of doc.powers ?? [])
			if (p.name === 'Enhanced Accuracy (skill)')
				notes.needsChoice.push('Enhanced Accuracy (skill): pick the skill again');
	return notes;
}
