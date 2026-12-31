// SPDX-License-Identifier: GPL-3.0-or-later
// Says in a few words what an edit did, for example "Raised Influence for 10 karma.", from the
// commands that were sent and the character before and after them.
import type { AnyCommand, Character } from '@chummer/engine';
import { ATTRIBUTE_NAMES } from '#lib/components/attribute-names.ts';
import { formatNumber, nuyen } from './numbers.ts';

export interface Moment {
	doc: Character;
	/** Career mode: what is left. */
	balances?: { karma: number; nuyen: number };
}

/** The object with this id anywhere in the character. */
function byId(value: unknown, id: string): Record<string, unknown> | undefined {
	if (!value || typeof value !== 'object') return undefined;
	if ((value as { id?: unknown }).id === id) return value as Record<string, unknown>;
	for (const child of Object.values(value)) {
		const hit = byId(child, id);
		if (hit) return hit;
	}
	return undefined;
}

const karma = (n: number) => `${formatNumber(n)} karma`;

const IDENTITY: Partial<Record<string, string>> = {
	playerName: 'player name'
};

/** What a change took and gave, as " for 10 karma", or nothing outside career mode. */
function price(before: Moment, after: Moment): { spent: string; gained: string } {
	const k = (before.balances?.karma ?? 0) - (after.balances?.karma ?? 0);
	const n = Math.round(((before.balances?.nuyen ?? 0) - (after.balances?.nuyen ?? 0)) * 100) / 100;
	const list = (sign: 1 | -1) => {
		const parts = [
			...(k * sign > 0 ? [karma(k * sign)] : []),
			...(n * sign > 0 ? [nuyen(n * sign)] : [])
		];
		return parts.length ? ` for ${parts.join(' and ')}` : '';
	};
	return { spent: list(1), gained: list(-1) };
}

const by = (what: string, before: unknown, after: unknown) =>
	Number(after ?? 0) >= Number(before ?? 0) ? `Raised ${what}` : `Lowered ${what}`;

function one(cmd: AnyCommand, before: Moment, after: Moment): string {
	const { spent, gained } = price(before, after);
	/** The name of a thing that is, or was, on the character. */
	const name = (id: string, fallback = 'it') => {
		const hit = byId(before.doc, id) ?? byId(after.doc, id);
		const text = typeof hit?.name === 'string' ? hit.name.trim() : '';
		return text || fallback;
	};
	const attribute = (a: string) => ATTRIBUTE_NAMES[a] ?? a;
	switch (cmd.type) {
		// Karma and nuyen.
		case 'improveAttribute':
			return `Raised ${attribute(cmd.abbrev)}${spent}`;
		case 'burnEdge':
			return 'Burned a point of Edge';
		case 'improveSkill':
			return `Raised ${cmd.name}${spent}`;
		case 'improveSkillGroup':
			return `Raised the ${cmd.name} group${spent}`;
		case 'improveKnowledgeSkill':
			return `Raised ${name(cmd.id)}${spent}`;
		case 'learnSpecialization':
			return `Learned the ${cmd.name} specialization${spent}`;
		case 'learnSpell':
		case 'learnComplexForm':
		case 'learnMartialArt':
		case 'learnMetamagic':
		case 'learnCritterPower':
			return `Learned ${cmd.name}${spent}`;
		case 'learnAIProgram':
			return `Installed ${cmd.name}${spent}`;
		case 'buyPowerPoint':
			return `Bought a power point${spent}`;
		case 'initiate':
			return `${after.doc.resEnabled && !after.doc.magEnabled ? 'Submerged' : 'Initiated'}${spent}`;
		case 'bondFocus':
			return `Bonded ${name(cmd.gearId)}${spent}`;
		case 'bondStackedFocus':
			return `Bonded the stacked focus${spent}`;
		case 'takeQuality':
			return `Took ${cmd.name}${spent}`;
		case 'removeQuality':
			return `Removed ${name(cmd.id)}${spent}`;
		case 'buy':
			return `Bought ${(cmd.item.qty ?? 1) > 1 ? `${cmd.item.qty} ` : ''}${cmd.item.name}${spent || ' for free'}`;
		case 'sell':
			return `Sold ${name(cmd.id)}${gained || ' for nothing'}`;
		case 'payLifestyle':
			return `Paid for ${name(cmd.id)}${(cmd.count ?? 1) > 1 ? ` ${cmd.count} times` : ''}${spent}`;
		case 'addExpense': {
			const amount = cmd.kind === 'Karma' ? karma : nuyen;
			return `${cmd.amount < 0 ? 'Spent' : 'Added'} ${amount(Math.abs(cmd.amount))}`;
		}
		case 'addWish':
			return `Added ${cmd.item.name} to the wishlist`;
		case 'updateWish': {
			const what = name(cmd.id);
			if (cmd.planned !== undefined)
				return cmd.planned ? `Put ${what} in the plan` : `Took ${what} out of the plan`;
			return `Changed ${what} on the wishlist`;
		}
		case 'removeWish':
			return `Took ${name(cmd.id)} off the wishlist`;
		case 'buyWishes': {
			const what = cmd.ids.length === 1 ? name(cmd.ids[0]) : `${cmd.ids.length} things`;
			return after.balances
				? `Bought ${what}${spent || ' for free'}`
				: `Added ${what} from the wishlist`;
		}
		case 'editExpense':
			return 'Changed the log entry';
		case 'undoExpense':
			return 'Took back the log entry';

		// Building.
		case 'setIdentity':
			return `Changed the ${IDENTITY[cmd.field] ?? cmd.field}`;
		case 'setMetatype':
			return `Changed the metatype to ${cmd.metavariant ?? cmd.name}`;
		case 'setPriority':
			return `Set the ${cmd.category === 'special' ? 'Magic or Resonance' : cmd.category} priority to ${cmd.value}`;
		case 'setTalent':
			return `Chose ${cmd.talent}`;
		case 'setAttribute': {
			const points = (m: Moment) => {
				const a = m.doc.attributes[cmd.abbrev];
				return a ? a.base + a.karma : 0;
			};
			return by(attribute(cmd.abbrev), points(before), points(after));
		}
		case 'setSkill':
		case 'setSkillGroup': {
			const list = cmd.type === 'setSkill' ? 'skills' : 'skillGroups';
			const points = (m: Moment) => {
				const s = m.doc[list].find((x) => x.name === cmd.name);
				return s ? s.base + s.karma : 0;
			};
			return by(
				cmd.type === 'setSkill' ? cmd.name : `the ${cmd.name} group`,
				points(before),
				points(after)
			);
		}
		case 'setKnowledgeSkill': {
			const points = (m: Moment) => {
				const s = m.doc.knowledgeSkills.find((x) => x.id === cmd.id);
				return s ? s.base + s.karma : 0;
			};
			return by(name(cmd.id), points(before), points(after));
		}
		case 'addSpecialization':
			return `Added the ${cmd.name} specialization`;
		case 'removeSpecialization':
			return `Removed the ${cmd.name} specialization`;
		case 'addKnowledgeSkill':
		case 'addItem':
			return `Added ${cmd.name}`;
		case 'removeItem':
		case 'removeKnowledgeSkill':
			return `Removed ${name(cmd.id)}`;
		case 'removeContact':
			return `Removed ${name(cmd.id, 'the contact')}`;
		case 'updateItem': {
			const what = name(cmd.id);
			if (cmd.rating !== undefined) return `Set ${what} to rating ${cmd.rating}`;
			if (cmd.qty !== undefined) return `Set the quantity of ${what} to ${cmd.qty}`;
			if (cmd.equipped !== undefined) return `${cmd.equipped ? 'Equipped' : 'Put away'} ${what}`;
			if (cmd.wirelessOn !== undefined)
				return `Turned wireless ${cmd.wirelessOn ? 'on' : 'off'} for ${what}`;
			if (cmd.location !== undefined)
				return cmd.location
					? `Moved ${what} to ${cmd.location}`
					: `Took ${what} out of its location`;
			if (cmd.notes !== undefined) return `Changed the notes on ${what}`;
			return `Changed ${what}`;
		}
		case 'addInitiationGrade':
			return 'Added a grade';
		case 'removeInitiationGrade':
			return 'Removed the last grade';
		case 'setTradition':
			return `Changed the tradition to ${cmd.name}`;
		case 'setTraditionSpirit':
			return `Changed the tradition's ${cmd.category} spirit`;
		case 'setMentorPower':
			return cmd.value
				? `Picked ${cmd.value} for the mentor spirit`
				: "Took back the mentor's pick";
		case 'setPowerPoints':
			return by('power points', before.doc.magSplitAdept, after.doc.magSplitAdept);
		case 'addLifeModule':
			return 'Added the life module';
		case 'setNuyenKarma':
			return `Set ${karma(cmd.karma)} aside for nuyen`;
		case 'setHouseRule':
		case 'clearHouseRules':
			return 'Changed the house rules';
		case 'setGameplayOption':
			return 'Changed the gameplay option';

		// People and spirits.
		case 'addContact':
			return `Added ${cmd.name.trim() || 'a contact'}`;
		case 'updateContact':
			return `Changed ${name(cmd.id, 'the contact')}`;
		case 'addSpirit':
			return `Added ${cmd.name}`;
		case 'updateSpirit':
			return `Changed ${name(cmd.id)}`;
		case 'removeSpirit':
			return `Removed ${name(cmd.id)}`;

		// Gear in play.
		case 'unbondFocus':
			return `Unbonded ${name(cmd.gearId)}`;
		case 'createStackedFocus':
			return 'Stacked the foci';
		case 'unbondStackedFocus':
			return 'Unbonded the stacked focus';
		case 'fireWeapon':
			return `Fired ${cmd.rounds} ${cmd.rounds === 1 ? 'round' : 'rounds'} from ${name(cmd.id)}`;
		case 'reloadWeapon':
			return `Reloaded ${name(cmd.id)}`;
		case 'unloadWeapon':
			return `Unloaded ${name(cmd.id)}`;
		case 'setActiveClip':
			return `Switched the clip of ${name(cmd.id)}`;
		case 'useGear':
			return `Used ${(cmd.count ?? 1) > 1 ? `${cmd.count} × ` : ''}${name(cmd.id)}`;
		case 'useDose':
			return `Took a dose of ${name(cmd.id)}`;
		case 'setDrugActive':
			return cmd.active ? `${name(cmd.id)} is active` : `${name(cmd.id)} wore off`;
		case 'swapMatrixAttributes':
		case 'setOverclocked':
		case 'setLifestyle':
			return `Changed ${name(cmd.id)}`;
		case 'setActiveCommlink':
			return `${name(cmd.id)} is ${cmd.active ? 'now' : 'no longer'} the active device`;
		case 'setHomeNode':
			return `${name(cmd.id)} is ${cmd.home ? 'now' : 'no longer'} the home node`;
		case 'setMatrixDamage':
		case 'setVehicleDamage':
			return `Changed the damage on ${name(cmd.id)}`;
		case 'addLocation':
			return `Added the location ${cmd.name}`;
		case 'removeLocation':
			return `Removed the location ${cmd.name}`;
		case 'setReputation':
			return 'Changed the reputation';

		// Effects and calendar.
		case 'sustain':
			return `Sustaining ${name(cmd.objectId)}`;
		case 'updateSustained':
			return 'Changed the sustained spell';
		case 'dropSustained':
			return `Stopped sustaining ${name(
				before.doc.sustained.find((x) => x.id === cmd.id)?.objectId ?? cmd.id
			)}`;
		case 'stayAt':
			return cmd.lifestyle
				? `Staying at a ${cmd.lifestyle} lifestyle`
				: 'Back to the lifestyle they need';
		case 'addLimitModifier':
		case 'removeLimitModifier':
			return cmd.type === 'addLimitModifier'
				? `Added ${cmd.name.trim() || 'the limit modifier'}`
				: `Removed ${name(cmd.id, 'the limit modifier')}`;
		case 'addCustomImprovement':
			return 'Added the improvement';
		case 'updateCustomImprovement':
			return 'Changed the improvement';
		case 'removeCustomImprovement':
			return 'Removed the improvement';
		case 'addCalendarWeek':
			return 'Added a week';
		case 'updateCalendarWeek':
			return 'Changed the notes of the week';
		case 'removeCalendarWeek':
			return 'Removed the week';
		case 'changeCalendarStart':
			return 'Moved the calendar';
	}
}

/** One sentence for an edit. An edit of several commands is named by its last, such as moving
 * an item to a location that is made first. */
export function describeChange(
	commands: readonly AnyCommand[],
	before: Moment,
	after: Moment
): string {
	return commands.length ? `${one(commands.at(-1)!, before, after)}.` : 'Saved.';
}
