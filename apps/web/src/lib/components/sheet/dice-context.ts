// SPDX-License-Identifier: GPL-3.0-or-later
// Lets dice pools on the sheet open the page's dice roller. Opening never rolls: the player first
// decides whether to spend Edge.
import type { DerivedValues, DiceRoll, Formula, LimitName, PoolPart } from '@chummer/engine';
import { getContext, setContext } from 'svelte';
import type { Aim, AttackType, Preset } from '#lib/rules/attack.ts';

const KEY = Symbol('dice-roller');

/** A limit that is not one of the character's own, such as a weapon's Accuracy. */
export interface NamedLimit {
	name: string;
	value: number;
}

export interface RollRequest {
	/** The pool, or the initiative dice when `initiative` is set. */
	dice: number;
	label: string;
	/** What the number leaves out, such as wounds. */
	note?: string;
	/** The value the dice are added to, for an initiative roll. */
	initiative?: number;
	/** What halves the first Initiative Score of a fight, offered as a switch. */
	halves?: string;
	/** Rolled by someone else, such as a spirit, so the character's qualities do not count. */
	notOwn?: boolean;
	/** The limit the test most likely has. The player can change it before rolling. */
	limit?: LimitName | NamedLimit;
	/** More limits to choose from, such as the Handling of each vehicle. */
	limits?: NamedLimit[];
	/** Hits needed, when the test says. */
	threshold?: number;
	/** What the roll resists: each hit takes one off `value`. */
	resist?: { what: string; value: number };
	/** A test to lift or carry: the kilograms without a hit, which each hit adds to. */
	lift?: Pick<DerivedValues, 'liftLimit' | 'overheadLimit' | 'carryLimit'>;
	/** What adds up to `dice`. */
	parts?: PoolPart[];
	/** How an initiative roll's score and dice add up. */
	formulas?: Formula[];
	/**
	 * Records the result where the roll came from: what the button says, and what it does. `own` is
	 * whether the player rolled real dice.
	 */
	record?: { label: (roll: DiceRoll) => string; run: (roll: DiceRoll, own: boolean) => void };
	/** An attack with a weapon: what it does, and its type and recoil compensation where known. */
	attack?: {
		damage: string;
		ap: string;
		type?: AttackType;
		rc?: string;
		/** The firing modes of the weapon, where it has them. */
		modes?: string[];
		/** Can fire shot, which spreads. */
		shotgun?: boolean;
		/** What Take Aim can do for it. */
		aim?: Aim;
		/** Aimed at a spot, which takes 3 hits, instead of at someone. */
		blast?: 'weapon' | 'spell';
		/** Takes the rounds from the clip. Left out where the sheet can't be changed. */
		fire?: (rounds: number) => void;
	};
	/** Common bonuses and deductions to offer for the test. */
	presets?: Preset[];
	/**
	 * Resists damage, which the player types in with its AP. The AP lowers the dice, but by no more
	 * than `armor`; `knockdown` boxes at once knock the character down.
	 */
	incoming?: {
		armor: number;
		knockdown: number;
		/** The damage is that of a fall: a box for each metre, always with this AP. */
		fall?: { ap: number };
	};
}

export type OpenRoller = (request: RollRequest) => void;

export const setDiceRoller = (open: OpenRoller) => setContext(KEY, open);
export const getDiceRoller = () => getContext<OpenRoller | undefined>(KEY);
