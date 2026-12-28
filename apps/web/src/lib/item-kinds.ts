// SPDX-License-Identifier: GPL-3.0-or-later
// Names for the kinds of items that come from the rules data.
const KIND_LABELS: Record<string, string> = {
	quality: 'Quality',
	lifestyleQuality: 'Lifestyle quality',
	armorMod: 'Armor mod',
	vehicleMod: 'Vehicle mod',
	weaponMount: 'Weapon mount',
	accessory: 'Weapon accessory',
	mentorSpirit: 'Mentor spirit',
	critterPower: 'Critter power',
	complexForm: 'Complex form',
	aiProgram: 'Program',
	martialArt: 'Martial art',
	knowledgeSkill: 'Knowledge skill',
	drugComponent: 'Drug component'
};
/** What to call a kind of item (ItemKind) in a list. */
export const kindLabel = (k: string) => KIND_LABELS[k] ?? k.charAt(0).toUpperCase() + k.slice(1);
