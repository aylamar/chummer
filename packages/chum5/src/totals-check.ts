// SPDX-License-Identifier: GPL-3.0-or-later
// The import check: the engine's totals for an imported character against the totals Chummer
// saved in the file, so a player can see where the app works something out differently.
import type { RulesIndex, XmlNodeJson } from '@chummer/data';
import {
	balances,
	buildSheet,
	checkBuild,
	collectImprovements,
	type Character
} from '@chummer/engine';

export interface TotalsDifference {
	/** What differs, such as "AGI" or "Karma left". */
	label: string;
	engine: number;
	chummer: number;
}

export interface TotalsCheck {
	/** How many totals were compared. */
	compared: number;
	differences: TotalsDifference[];
}

const text = (n: XmlNodeJson | undefined, k: string) => n?.c?.find((c) => c.n === k)?.t;

/**
 * Compare the engine's totals with the ones Chummer saved: each attribute's total value
 * (<attributes><attribute><totalvalue>), Essence (<totaless>), and the karma and nuyen left
 * (<karma> and <nuyen>: what is left to spend in creation, the current balance in career mode).
 * The engine works from the document and its own improvements, not the saved ones, so this
 * checks the whole chain the app uses.
 */
export function checkTotals(
	root: XmlNodeJson,
	character: Character,
	rules: RulesIndex
): TotalsCheck {
	const improvements = collectImprovements(character, rules).improvements;
	const sheet = buildSheet(character, { rules, improvements });
	const out: TotalsCheck = { compared: 0, differences: [] };
	const compare = (label: string, engine: number, saved: string | undefined, within = 0) => {
		if (saved === undefined || saved.trim() === '') return;
		const chummer = Number(saved);
		if (!Number.isFinite(chummer)) return;
		out.compared++;
		if (Math.abs(engine - chummer) > within) out.differences.push({ label, engine, chummer });
	};
	const saved = new Map(
		(root.c?.find((c) => c.n === 'attributes')?.c ?? [])
			.filter((a) => a.n === 'attribute')
			.map((a) => [text(a, 'name') ?? '', text(a, 'totalvalue')])
	);
	for (const a of [...sheet.attributes, ...sheet.specialAttributes])
		compare(a.abbrev, a.totalValue, saved.get(a.abbrev));
	compare('Essence', Math.round(sheet.essence * 1000) / 1000, text(root, 'totaless'), 0.005);
	if (character.created) {
		const b = balances(character);
		compare('Karma', b.karma, text(root, 'karma'));
		compare('Nuyen', b.nuyen, text(root, 'nuyen'), 0.5);
	} else {
		const check = checkBuild(character, { rules, improvements, sheet });
		compare(
			'Karma left',
			check.pools.karma.available - check.pools.karma.used,
			text(root, 'karma')
		);
		compare(
			'Nuyen left',
			Math.round((check.pools.nuyen.available - check.pools.nuyen.used) * 100) / 100,
			text(root, 'nuyen'),
			0.5
		);
	}
	return out;
}
