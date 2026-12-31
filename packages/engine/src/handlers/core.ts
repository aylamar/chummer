// SPDX-License-Identifier: GPL-3.0-or-later
// Hand-ported bonus handlers from Chummer/Backend/Improvements/AddImprovementCollection.cs, most used
// first. Each handler names the C# method it ports. Prompts are answered by the forced value (the
// item's stored choice), as Chummer does when it re-applies a bonus.
//
// Some handlers also create child objects in Chummer (a limit modifier, a quality, a contact, a
// gear item) and point the improvement at the child's instance id. Here those children are items
// of the character document, added by edit commands, so the improvement's name is left empty.
import type { XmlNodeJson } from '@chummer/data';
import { processFixedValues as processFixedValuesText } from '@chummer/expr';
import { fixedAttribute, grantedPowerSelect, splitPowerName } from '../adept-powers.ts';
import {
	childOf,
	childrenOf,
	innerText,
	registerHandler,
	textIn,
	type BonusContext
} from '../bonus.ts';
import type { ImprovementType } from '../improvement-types.ts';

const isTrue = (s: string | undefined) => s?.toLowerCase() === 'true';

/** precedence attribute or element turns into the "precedenceN" unique name. */
function precedenceUnique(
	node: XmlNodeJson,
	ctx: BonusContext,
	groups = false,
	inName = false
): string {
	const p = node.a?.precedence ?? (inName ? childOf(node, 'name')?.a?.precedence : undefined);
	if (p) return 'precedence' + p;
	if (groups && node.a?.group) return 'group' + node.a.group;
	return ctx.unique;
}

/** The choice for a select prompt: the forced value, else the node's own fixed choice. */
function chosen(ctx: BonusContext, fallback = ''): string {
	return ctx.forcedValue || fallback;
}

/** Port of AddImprovementCollection.specificattribute. */
registerHandler('specificattribute', (node, ctx) => {
	let name = textIn(node, 'name') ?? '';
	const max = textIn(node, 'max');
	// CHUMMER: "N-natural" means up to N natural maximum; it needs the metatype maximum, which the
	// attribute code applies, so it is stored as the plain number here.
	const maxValue = max ? ctx.int(max.replace(/-natural$/, '')) : 0;
	if (childOf(node, 'affectbase') && name) name += 'Base';
	ctx.add('Attribute', name, {
		uniqueName: precedenceUnique(node, ctx, false, true),
		min: ctx.int(textIn(node, 'min')),
		max: maxValue,
		augmented: ctx.dec(textIn(node, 'val')),
		augmentedMax: ctx.int(textIn(node, 'aug')),
		condition: textIn(node, 'condition') ?? ''
	});
	if (max?.endsWith('-natural')) ctx.warn(`${name}: "-natural" maximum needs the metatype maximum`);
});

/** Port of AddImprovementCollection.selectattribute. */
registerHandler('selectattribute', (node, ctx) => {
	const allowed = childrenOf(node, 'attribute').map((a) => a.t ?? '');
	const selected = chosen(ctx, allowed.length === 1 ? allowed[0] : '');
	if (!selected) {
		ctx.warn('selectattribute needs a choice');
		return;
	}
	ctx.select(selected);
	ctx.add('Attribute', childOf(node, 'affectbase') ? selected + 'Base' : selected, {
		min: ctx.int(textIn(node, 'min')),
		max: ctx.int(textIn(node, 'max')),
		augmented: ctx.dec(textIn(node, 'val')),
		augmentedMax: ctx.int(textIn(node, 'aug'))
	});
});

/** Port of AddImprovementCollection.limitmodifier. */
// CHUMMER: Chummer names the improvement after a LimitModifier object it creates; the limit's name
// stands in for it here, so the sheet can list the modifier under its limit.
registerHandler('limitmodifier', (node, ctx) => {
	ctx.add('LimitModifier', textIn(node, 'limit') ?? '', {
		value: ctx.dec(textIn(node, 'value')),
		rating: 0,
		condition: textIn(node, 'condition') ?? ''
	});
});

/** Port of AddImprovementCollection.conditionmonitor. */
registerHandler('conditionmonitor', (node, ctx) => {
	const physical = textIn(node, 'physical');
	if (physical) ctx.add('PhysicalCM', '', { value: ctx.dec(physical) });
	const stun = textIn(node, 'stun');
	if (stun) ctx.add('StunCM', '', { value: ctx.dec(stun) });
	const parts: [string, ImprovementType][] = [
		['threshold', 'CMThreshold'],
		['thresholdoffset', 'CMThresholdOffset'],
		['sharedthresholdoffset', 'CMSharedThresholdOffset']
	];
	for (const [el, type] of parts) {
		const n = childOf(node, el);
		if (n)
			ctx.add(type, '', {
				uniqueName: n.a?.precedence ? 'precedence' + n.a.precedence : ctx.unique,
				value: ctx.dec(innerText(n))
			});
	}
	const overflow = childOf(node, 'overflow');
	if (overflow) ctx.add('CMOverflow', '', { value: ctx.dec(innerText(overflow)) });
});

/** Armor-like bonuses: armor, firearmor, coldarmor... Port of AddImprovementCollection.armor. */
const ARMOR: Record<string, ImprovementType> = {
	armor: 'Armor',
	firearmor: 'FireArmor',
	coldarmor: 'ColdArmor',
	electricityarmor: 'ElectricityArmor',
	acidarmor: 'AcidArmor',
	fallingarmor: 'FallingArmor',
	dodge: 'Dodge'
};
for (const [name, type] of Object.entries(ARMOR))
	registerHandler(name, (node, ctx) =>
		ctx.add(type, '', {
			uniqueName: precedenceUnique(node, ctx, true),
			value: ctx.dec(innerText(node))
		})
	);

/** Port of AddImprovementCollection.selectrestricted. */
registerHandler('selectrestricted', (_node, ctx) => {
	const v = ctx.forcedValue;
	ctx.selectedValue = v;
	ctx.add('Restricted', v);
});

/** Port of AddImprovementCollection.specificskill. */
registerHandler('specificskill', (node, ctx) => {
	const addToRating = isTrue(textIn(node, 'applytorating'));
	const condition = textIn(node, 'condition') ?? '';
	const uniqueName = precedenceUnique(node, ctx);
	const name = textIn(node, 'name') ?? '';
	const bonus = textIn(node, 'bonus');
	if (bonus) ctx.add('Skill', name, { uniqueName, value: ctx.dec(bonus), addToRating, condition });
	if (childOf(node, 'disablespecializationeffects'))
		ctx.add('DisableSpecializationEffects', name, { uniqueName, condition });
	const max = textIn(node, 'max');
	if (max) ctx.add('Skill', name, { uniqueName, max: ctx.int(max), addToRating, condition });
	const misc = textIn(node, 'misceffect');
	if (misc) ctx.add('Skill', name, { uniqueName, target: misc, condition });
});

/** Port of AddImprovementCollection.selectskill (the improvements; adding a knowledge skill is an edit). */
registerHandler('selectskill', (node, ctx) => {
	let forced = ctx.forcedValue;
	if (forced === '+2 to a Combat Skill') forced = '';
	const skill = forced || node.a?.skillcategory || '';
	if (!forced) ctx.warn('selectskill needs a choice');
	ctx.selectedValue = skill;
	const addToRating = isTrue(textIn(node, 'applytorating'));
	const val = textIn(node, 'val');
	const max = textIn(node, 'max');
	if (val) ctx.add('Skill', skill, { value: ctx.dec(val), addToRating });
	if (isTrue(textIn(node, 'disablespecializationeffects')))
		ctx.add('DisableSpecializationEffects', skill);
	if (max) ctx.add('Skill', skill, { max: ctx.int(max), addToRating });
});

/** Port of AddImprovementCollection.unlockskills. */
registerHandler('unlockskills', (node, ctx) => {
	const options = innerText(node)
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean);
	const pick = options.length === 1 ? options[0]! : ctx.nextForcedValue() || options[0];
	if (!pick) return;
	ctx.add('SpecialSkills', pick, { target: node.a?.name ?? '' });
});

/**
 * Skill category, group and attribute bonuses. Port of AddImprovementCollection.skillcategory,
 * skillgroup, skillattribute and skilllinkedattribute; the last two honour a precedence.
 */
for (const [name, type] of [
	['skillcategory', 'SkillCategory'],
	['skillgroup', 'SkillGroup'],
	['skillattribute', 'SkillAttribute'],
	['skilllinkedattribute', 'SkillLinkedAttribute']
] as const)
	registerHandler(name, (node, ctx) => {
		const target = textIn(node, 'name');
		if (!target) return;
		const precedence =
			type === 'SkillAttribute' || type === 'SkillLinkedAttribute'
				? (node.a?.precedence ?? childOf(node, 'name')?.a?.precedence)
				: undefined;
		ctx.add(type, target, {
			...(precedence !== undefined ? { uniqueName: `precedence${precedence}` } : {}),
			value: ctx.dec(textIn(node, 'bonus')),
			exclude: textIn(node, 'exclude') ?? '',
			addToRating: isTrue(textIn(node, 'applytorating')),
			condition: textIn(node, 'condition') ?? ''
		});
	});

/**
 * Port of AddImprovementCollection.weaponspecificdice (CreateWeaponSpecificImprovement): dice for
 * the weapon chosen when the item was added. CHUMMER: Chummer keys the improvement by the weapon's
 * id and keeps its name as the item's extra; the extra is all that is stored here, so the sheet
 * matches the weapon by id or by name.
 */
registerHandler('weaponspecificdice', (node, ctx) => {
	const weapon = ctx.forcedValue;
	if (!weapon) {
		ctx.warn('weaponspecificdice needs a weapon.');
		return;
	}
	ctx.selectedValue = weapon;
	ctx.add('WeaponSpecificDice', weapon, { value: ctx.dec(innerText(node)) });
});

/** Port of AddImprovementCollection.weaponaccuracy. */
registerHandler('weaponaccuracy', (node, ctx) =>
	ctx.add('WeaponAccuracy', textIn(node, 'name') ?? '', { value: ctx.dec(textIn(node, 'value')) })
);

/**
 * Port of AddImprovementCollection.addmetamagic: a metamagic the item gives. CHUMMER: Chummer
 * adds a Metamagic item and keys the improvement by its id; here the improvement carries the
 * metamagic's name and the sheet lists it. Requirements are not checked (all data uses forced).
 */
registerHandler('addmetamagic', (node, ctx) => {
	const name = innerText(node).trim();
	if (name) ctx.add('Metamagic', name, {});
});

/** Port of AddImprovementCollection.replaceattributes: new metatype limits for attributes. */
registerHandler('replaceattributes', (node, ctx) => {
	for (const r of childrenOf(node, 'replaceattribute')) {
		const name = textIn(r, 'name');
		if (!name) continue;
		const int = (key: string) => Math.trunc(Number(textIn(r, key) ?? 0)) || 0;
		ctx.add('ReplaceAttribute', name, {
			value: 0,
			min: int('min'),
			max: int('max'),
			augmentedMax: int('aug')
		});
	}
});

/** Port of AddImprovementCollection.enableattribute. */
registerHandler('enableattribute', (node, ctx) => {
	const name = (textIn(node, 'name') ?? '').toUpperCase();
	if (name === 'MAG' || name === 'RES' || name === 'DEP')
		ctx.add('Attribute', name, { uniqueName: 'enableattribute', rating: 0 });
});

const TABS: Record<string, string> = {
	MAGICIAN: 'Magician',
	ADEPT: 'Adept',
	TECHNOMANCER: 'Technomancer',
	'ADVANCED PROGRAMS': 'Advanced Programs',
	CRITTER: 'Critter'
};
/** Port of AddImprovementCollection.enabletab. */
registerHandler('enabletab', (node, ctx) => {
	for (const n of childrenOf(node, 'name')) {
		const tab = TABS[(n.t ?? '').toUpperCase()];
		if (tab) ctx.add('SpecialTab', tab, { uniqueName: 'enabletab', rating: 0 });
	}
});

/** Port of AddImprovementCollection.initiativedice (initiativepass calls it). */
for (const name of ['initiativedice', 'initiativepass'])
	registerHandler(name, (node, ctx) => {
		const p = node.a?.precedence;
		ctx.add('InitiativeDice', '', {
			// CHUMMER: the unique name is the element name, so dice from two sources do not stack.
			uniqueName: p ? 'precedence' + p : node.n,
			value: ctx.dec(innerText(node))
		});
	});

/** Port of AddImprovementCollection.matrixinitiativedice (matrixinitiativepass calls it). */
for (const name of ['matrixinitiativedice', 'matrixinitiativepass'])
	registerHandler(name, (node, ctx) =>
		// CHUMMER: always the "matrixinitiativepass" unique name, ignoring precedence.
		ctx.add('MatrixInitiativeDice', '', {
			uniqueName: 'matrixinitiativepass',
			value: ctx.dec(innerText(node))
		})
	);

/** Port of AddImprovementCollection.softweave and smartlink: fixed unique names. */
registerHandler('softweave', (_node, ctx) => ctx.add('SoftWeave', '', { uniqueName: 'softweave' }));
registerHandler('smartlink', (node, ctx) =>
	ctx.add('Smartlink', '', { uniqueName: 'smartlink', value: ctx.dec(innerText(node)) })
);

/** Port of AddImprovementCollection.selecttradition. */
registerHandler('selecttradition', (_node, ctx) => {
	ctx.selectedValue = ctx.forcedValue;
	ctx.add('Tradition', ctx.forcedValue);
});

/** Port of AddImprovementCollection.selectmentorspirit (the mentor is an item of its own). */
registerHandler('selectmentorspirit', (_node, ctx) => {
	ctx.selectedValue = ctx.forcedValue;
	ctx.add('MentorSpirit', '', { uniqueName: ctx.forcedValue });
});

/** Port of AddImprovementCollection.selectparagon. */
registerHandler('selectparagon', (_node, ctx) => {
	ctx.selectedValue = ctx.forcedValue;
	ctx.add('Paragon', '', { uniqueName: ctx.forcedValue });
});

/** Port of AddImprovementCollection.selectweapon. */
registerHandler('selectweapon', (_node, ctx) => {
	ctx.selectedValue = ctx.forcedValue;
	ctx.add('Text', ctx.forcedValue);
});

/** Port of AddImprovementCollection.selectarmor. */
registerHandler('selectarmor', (_node, ctx) => {
	ctx.selectedValue = ctx.forcedValue;
	ctx.add('Text', ctx.forcedValue);
});

/** Port of AddImprovementCollection.prototypetranshuman. */
registerHandler('prototypetranshuman', (node, ctx) =>
	ctx.add('PrototypeTranshuman', innerText(node), { rating: ctx.rating })
);

/** Port of AddImprovementCollection.addqualities and selectquality: one improvement per quality. */
registerHandler('addqualities', (node, ctx) => {
	for (const q of childrenOf(node, 'addquality')) {
		const count = q.a?.rating ? ctx.int(q.a.rating) : 1;
		for (let i = 0; i < count; i++) ctx.add('SpecificQuality', '');
	}
});
registerHandler('selectquality', (_node, ctx) => ctx.add('SpecificQuality', ''));

/** Port of AddImprovementCollection.addgear. */
registerHandler('addgear', (_node, ctx) => ctx.add('Gear', ''));
/** Port of AddImprovementCollection.addweapon. */
registerHandler('addweapon', (_node, ctx) => ctx.add('Weapon', ''));
/** Port of AddImprovementCollection.naturalweapon; naturalWeapons (metatype.ts) makes the weapon. */
registerHandler('naturalweapon', (node, ctx) =>
	ctx.add('Weapon', textIn(node, 'name') ?? ctx.input.friendlyName ?? '')
);

/** Port of AddImprovementCollection.addcontact. */
registerHandler('addcontact', (node, ctx) => {
	ctx.add('AddContact', '');
	const loyalty = textIn(node, 'forcedloyalty');
	if (loyalty) ctx.add('ContactForcedLoyalty', '', { value: ctx.dec(loyalty) });
	if (isTrue(textIn(node, 'free'))) ctx.add('ContactMakeFree', '');
	if (isTrue(textIn(node, 'forcegroup'))) ctx.add('ContactForceGroup', '');
});

/** Port of AddImprovementCollection.movementreplace. */
registerHandler('movementreplace', (node, ctx) => {
	const speed = (textIn(node, 'speed') ?? '').toUpperCase();
	const type: ImprovementType =
		speed === 'RUN' ? 'RunSpeed' : speed === 'SPRINT' ? 'SprintSpeed' : 'WalkSpeed';
	const value = ctx.dec(textIn(node, 'val'));
	const category = textIn(node, 'category');
	for (const c of category ? [category] : ['Ground', 'Swim', 'Fly']) ctx.add(type, c, { value });
});

/** walkmultiplier, runmultiplier and sprintbonus. Port of AddImprovementCollection.walkmultiplier. */
for (const [name, plain, percent] of [
	['walkmultiplier', 'WalkMultiplier', 'WalkMultiplierPercent'],
	['runmultiplier', 'RunMultiplier', 'RunMultiplierPercent'],
	['sprintbonus', 'SprintBonus', 'SprintBonusPercent']
] as const)
	registerHandler(name, (node, ctx) => {
		const category = textIn(node, 'category');
		if (!category) return;
		const val = textIn(node, 'val');
		if (val && ctx.dec(val) !== 0) ctx.add(plain, category, { value: ctx.dec(val) });
		const pct = textIn(node, 'percent');
		if (pct && ctx.dec(pct) !== 0) ctx.add(percent, category, { value: ctx.dec(pct) });
	});

/** Port of AddImprovementCollection.addlimb. */
registerHandler('addlimb', (node, ctx) =>
	ctx.add('AddLimb', textIn(node, 'limbslot') ?? '', {
		uniqueName: precedenceUnique(node, ctx),
		value: ctx.dec(textIn(node, 'val'))
	})
);

/** Port of AddImprovementCollection.restrictedgear. */
registerHandler('restrictedgear', (node, ctx) => {
	let value = textIn(node, 'availability');
	let count = textIn(node, 'amount');
	if (!count) {
		count = '1';
		if (!value) value = innerText(node);
	}
	ctx.add('RestrictedGear', '', { value: ctx.dec(value), rating: ctx.int(count) });
});

/** Port of AddImprovementCollection.hardwires. */
registerHandler('hardwires', (node, ctx) => {
	const skill = ctx.forcedValue || node.a?.select || '';
	ctx.selectedValue = skill;
	// CHUMMER: non-exotic hardwires use the skill name as their unique name, so they do not stack.
	const exotic = /\(.+\)$/.test(skill);
	ctx.add('Hardwire', skill, {
		uniqueName: exotic ? ctx.unique : skill,
		value: ctx.dec(innerText(node))
	});
});

/** Port of AddImprovementCollection.skillgroupdisablechoice (Incompetent). */
registerHandler('skillgroupdisablechoice', (_node, ctx) => {
	ctx.selectedValue = ctx.forcedValue;
	if (ctx.forcedValue) ctx.add('SkillGroupDisable', ctx.forcedValue);
});

/** Port of AddImprovementCollection.skillwire and skillsoftaccess. */
for (const [name, type] of [
	['skillwire', 'Skillwire'],
	['skillsoftaccess', 'SkillsoftAccess']
] as const)
	registerHandler(name, (node, ctx) => {
		const precedence = node.a?.precedence;
		ctx.add(type, '', {
			uniqueName: precedence ? `precedence${precedence}` : ctx.unique,
			value: ctx.dec(innerText(node))
		});
	});

/**
 * Port of AddImprovementCollection.activesoft and skillsoft. The item's extra is the skill.
 * CHUMMER: a skillsoft's improvement names a new knowledge skill's id; here it names the skill,
 * which the sheet adds while a skilljack runs it.
 */
for (const [name, type] of [
	['activesoft', 'Activesoft'],
	['skillsoft', 'Skillsoft']
] as const)
	registerHandler(name, (node, ctx) => {
		const skill = ctx.forcedValue;
		ctx.selectedValue = skill;
		if (skill)
			ctx.add(type, skill, {
				value: ctx.dec(textIn(node, 'val')),
				// What the skill is when the character does not know it already.
				...(type === 'Skillsoft' && node.a?.skillcategory ? { target: node.a.skillcategory } : {})
			});
	});

/** Port of AddImprovementCollection.weaponskillaccuracy. */
registerHandler('weaponskillaccuracy', (node, ctx) => {
	const skill = ctx.forcedValue || textIn(node, 'name') || '';
	ctx.selectedValue = skill;
	ctx.add('WeaponSkillAccuracy', skill, { value: ctx.dec(textIn(node, 'value')) });
});

/** Port of AddImprovementCollection.spellcategorydicepool (spellcategory calls it). */
for (const name of ['spellcategory', 'spellcategorydicepool'])
	registerHandler(name, (node, ctx) =>
		ctx.add('SpellCategory', textIn(node, 'name') ?? '', {
			value: ctx.dec(textIn(node, 'val')),
			condition: textIn(node, 'condition') ?? ''
		})
	);

/**
 * Port of AddImprovementCollection.addskillspecialization: a free specialization. CHUMMER: Chummer
 * adds the specialization to the skill and keys the improvement by its id; the document stores
 * choices only, so the improvement carries the specialization's name and the sheet adds it.
 */
registerHandler('addskillspecialization', (node, ctx) => {
	const skill = textIn(node, 'skill') ?? '';
	const spec = textIn(node, 'spec') ?? '';
	if (skill && spec) ctx.add('SkillSpecialization', skill, { uniqueName: spec });
});

/**
 * Port of AddImprovementCollection.addskillspecializationoption: a specialization the skill may
 * take, for each of <skills><skill> or the single <skill>.
 */
registerHandler('addskillspecializationoption', (node, ctx) => {
	const list = childrenOf(childOf(node, 'skills') ?? { n: 'skills' }, 'skill').map(
		(n) => n.t ?? ''
	);
	const skills = list.length ? list : [textIn(node, 'skill') ?? ''];
	const spec = textIn(node, 'spec') ?? '';
	for (const skill of skills.filter(Boolean))
		ctx.add('SkillSpecializationOption', skill, { uniqueName: spec });
});

/** Port of AddImprovementCollection.spelldicepool: a bonus for one spell, by id or name. */
registerHandler('spelldicepool', (node, ctx) =>
	ctx.add('SpellDicePool', textIn(node, 'id') ?? textIn(node, 'name') ?? '', {
		value: ctx.dec(textIn(node, 'val'))
	})
);

/** Port of AddImprovementCollection.spellcategorydrain. */
registerHandler('spellcategorydrain', (node, ctx) => {
	const category = textIn(node, 'category') ?? ctx.selectedValue;
	if (!category.trim()) {
		ctx.warn('spellcategorydrain needs a category.');
		return;
	}
	ctx.add('SpellCategoryDrain', category, { value: ctx.dec(textIn(node, 'val')) });
});

/**
 * Port of AddImprovementCollection.spellcategorydamage, spelldescriptordamage and
 * spelldescriptordrain.
 */
for (const [name, type, key] of [
	['spellcategorydamage', 'SpellCategoryDamage', 'category'],
	['spelldescriptordamage', 'SpellDescriptorDamage', 'descriptor'],
	['spelldescriptordrain', 'SpellDescriptorDrain', 'descriptor']
] as const)
	registerHandler(name, (node, ctx) =>
		ctx.add(type, textIn(node, key) ?? '', { value: ctx.dec(textIn(node, 'val')) })
	);

/** Port of AddImprovementCollection.CreateWeaponCategoryImprovement. */
const WEAPON_CATEGORY: Record<string, ImprovementType> = {
	weaponcategorydice: 'WeaponCategoryDice',
	weaponcategorydv: 'WeaponCategoryDV',
	weaponcategoryap: 'WeaponCategoryAP',
	weaponcategoryaccuracy: 'WeaponCategoryAccuracy',
	weaponcategoryreach: 'WeaponCategoryReach'
};
for (const [name, type] of Object.entries(WEAPON_CATEGORY))
	registerHandler(name, (node, ctx) => {
		let selected: string;
		if (childOf(node, 'selectskill') || childOf(node, 'selectcategory')) selected = ctx.forcedValue;
		else selected = textIn(node, 'name') ?? '';
		ctx.selectedValue = selected;
		ctx.add(type, selected, { value: ctx.dec(textIn(node, 'bonus') ?? textIn(node, 'value')) });
	});

/** Port of AddImprovementCollection.cyberseeker. */
registerHandler('cyberseeker', (node, ctx) => ctx.add('Seeker', innerText(node), { rating: 0 }));

/** Port of AddImprovementCollection.lifestylecost. */
registerHandler('lifestylecost', (node, ctx) =>
	ctx.add('LifestyleCost', node.a?.lifestyle ?? '', {
		value: ctx.dec(innerText(node)),
		condition: node.a?.condition ?? ''
	})
);

/** Port of AddImprovementCollection.drainvalue and fadingvalue. */
registerHandler('drainvalue', (node, ctx) =>
	ctx.add('DrainValue', node.a?.specific ?? '', { value: ctx.dec(innerText(node)) })
);
registerHandler('fadingvalue', (node, ctx) =>
	ctx.add('FadingValue', node.a?.specific ?? '', { value: ctx.dec(innerText(node)) })
);

/** Port of AddImprovementCollection.reach. */
registerHandler('reach', (node, ctx) =>
	ctx.add('Reach', node.a?.name ?? '', { value: ctx.dec(innerText(node)) })
);

/** Port of AddImprovementCollection.qualitylevel. */
registerHandler('qualitylevel', (node, ctx) =>
	ctx.add('QualityLevel', node.a?.group ?? '', { value: ctx.int(innerText(node)) })
);

/**
 * Port of AddImprovementCollection.blackmarketdiscount: the improved name is the category picked
 * (options.xml blackmarketpipelinecategories), which is the item's extra.
 */
registerHandler('blackmarketdiscount', (_node, ctx) => {
	ctx.selectedValue = chosen(ctx);
	ctx.add('BlackMarketDiscount', ctx.selectedValue);
});

/** Port of AddImprovementCollection.nuyenamt. */
registerHandler('nuyenamt', (node, ctx) =>
	// CHUMMER: the condition goes in the improved name, not the condition.
	ctx.add('Nuyen', node.a?.condition ?? '', { value: ctx.dec(innerText(node)) })
);

/** Power levels: a power without levels always counts as one level. */
function powerLevels(ctx: BonusContext, power: string, levels: number): number {
	const rec = ctx.input.lookup?.('powers.xml', power);
	const hasLevels = rec ? isTrue(rec.c?.find((c) => c.n === 'levels')?.t) : true;
	return hasLevels ? levels : 1;
}

/** Port of AddImprovementCollection.specificpower (adding the power itself is an edit). */
registerHandler('specificpower', (node, ctx) => {
	if (ctx.input.flags?.adept === false) return;
	const name = textIn(node, 'name');
	if (!name) return;
	// The unique name is the power's extra: the skill, attribute or text it asks for, if it does.
	const select = grantedPowerSelect(ctx.input.lookup?.('powers.xml', name), node);
	const extra = fixedAttribute(select) ?? (select ? ctx.nextForcedValue() : '');
	if (select && !extra) ctx.warn(`${name} needs a choice`);
	const levels = powerLevels(ctx, name, Number.parseInt(textIn(node, 'val') ?? '0', 10) || 0);
	const type: ImprovementType = textIn(node, 'pointsperlevel')?.trim()
		? 'AdeptPowerFreePoints'
		: 'AdeptPowerFreeLevels';
	ctx.add(type, name, { uniqueName: extra, rating: levels });
});

/** Port of AddImprovementCollection.selectpowers: one prompt per <selectpower>, answered in order. */
registerHandler('selectpowers', (node, ctx) => {
	if (ctx.input.flags?.adept === false) return;
	for (const sp of childrenOf(node, 'selectpower')) {
		const shown = ctx.nextForcedValue();
		if (!shown) {
			ctx.warn('selectpowers needs a choice');
			continue;
		}
		ctx.select(shown);
		const known = (n: string) => !!ctx.input.lookup?.('powers.xml', n);
		const { name: power, extra } = splitPowerName(shown, known);
		const ppl = textIn(sp, 'pointsperlevel');
		ctx.add(ppl?.trim() ? 'AdeptPowerFreePoints' : 'AdeptPowerFreeLevels', power, {
			uniqueName: extra,
			rating: powerLevels(ctx, power, ctx.int(textIn(sp, 'val')))
		});
	}
});

/** Port of AddImprovementCollection.selectattributes: one prompt per <selectattribute>. */
registerHandler('selectattributes', (node, ctx) => {
	for (const sa of childrenOf(node, 'selectattribute')) {
		const allowed = childrenOf(sa, 'attribute').map((a) => a.t ?? '');
		const attr = ctx.nextForcedValue() || (allowed.length === 1 ? allowed[0]! : '');
		if (!attr) {
			ctx.warn('selectattributes needs a choice');
			continue;
		}
		ctx.select(attr);
		ctx.add('Attribute', attr, {
			min: ctx.int(textIn(sa, 'min')),
			max: ctx.int(textIn(sa, 'max')),
			augmented: ctx.dec(textIn(sa, 'val')),
			augmentedMax: ctx.int(textIn(sa, 'aug'))
		});
	}
});

/** Port of AddImprovementCollection.livingpersona: the bonus text, signed, is the improved name. */
const PERSONA: [string, ImprovementType][] = [
	['devicerating', 'LivingPersonaDeviceRating'],
	['programlimit', 'LivingPersonaProgramLimit'],
	['attack', 'LivingPersonaAttack'],
	['sleaze', 'LivingPersonaSleaze'],
	['dataprocessing', 'LivingPersonaDataProcessing'],
	['firewall', 'LivingPersonaFirewall'],
	['matrixcm', 'LivingPersonaMatrixCM']
];
registerHandler('livingpersona', (node, ctx) => {
	for (const [el, type] of PERSONA) {
		let v = textIn(node, el);
		if (!v) continue;
		v = processFixedValuesText(v, ctx.rating).replaceAll('Rating', String(ctx.rating));
		if (/^\d+$/.test(v) && Number(v) > 0) v = '+' + v;
		ctx.add(type, v);
	}
});

// Life module bonuses (Run Faster).

/**
 * Port of AddImprovementCollection.attributelevel. With options the choice is the item's stored
 * choice (or the only option).
 */
registerHandler('attributelevel', (node, ctx) => {
	const value = ctx.dec(textIn(node, 'val') ?? '1');
	let name = textIn(node, 'name') ?? '';
	if (!name) {
		const options = (childOf(node, 'options')?.c ?? [])
			.map((o) => o.t ?? '')
			.filter((o) => o !== 'ESS');
		// A module can ask more than once (Celebrity): each prompt takes the next stored choice.
		name = options.length === 1 ? options[0]! : ctx.nextForcedValue();
		if (!name) {
			ctx.warn('attributelevel needs a choice');
			return;
		}
		ctx.select(name);
	}
	ctx.add('Attributelevel', name, { value });
});

/** Port of AddImprovementCollection.skilllevel. */
registerHandler('skilllevel', (node, ctx) => {
	const value = ctx.dec(textIn(node, 'val') ?? '1');
	let name = textIn(node, 'name') ?? '';
	if (!name && childOf(node, 'selectskill')) {
		name = chosen(ctx);
		if (!name) {
			ctx.warn('skilllevel needs a choice');
			return;
		}
		ctx.select(name);
	}
	if (name) ctx.add('SkillLevel', name, { value });
	else ctx.warn('skilllevel without a skill');
});

/**
 * Port of AddImprovementCollection.knowledgeskilllevel: without selectskill it grants free
 * knowledge skill points.
 */
registerHandler('knowledgeskilllevel', (node, ctx) => {
	const value = ctx.dec(textIn(node, 'val') ?? '1');
	if (childOf(node, 'selectskill')) {
		const name = chosen(ctx);
		if (!name) {
			ctx.warn('knowledgeskilllevel needs a choice');
			return;
		}
		ctx.select(name);
		ctx.add('SkillLevel', name, { value });
	} else ctx.add('FreeKnowledgeSkills', '', { value });
});

/** Port of AddImprovementCollection.knowledgeskillpoints. */
registerHandler('knowledgeskillpoints', (node, ctx) =>
	ctx.add('FreeKnowledgeSkills', '', { value: ctx.dec(innerText(node)) })
);

/** Port of AddImprovementCollection.skillgrouplevel. */
registerHandler('skillgrouplevel', (node, ctx) => {
	const value = ctx.dec(textIn(node, 'val') ?? '1');
	let name = textIn(node, 'name') ?? '';
	if (!name && childOf(node, 'selectskillgroup')) {
		name = chosen(ctx);
		if (!name) {
			ctx.warn('skillgrouplevel needs a choice');
			return;
		}
		ctx.select(name);
	}
	if (name) ctx.add('SkillGroupLevel', name, { value });
});

// Port of AddImprovementCollection.pushtext and pushtextforqualitygroup: they queue a forced
// choice for the next prompt; stored choices answer prompts here, so they do nothing.
registerHandler('pushtext', () => undefined);
registerHandler('pushtextforqualitygroup', () => undefined);

/** Port of AddImprovementCollection.metamagiclimit: the metamagic each grade may take. */
registerHandler('metamagiclimit', (node, ctx) => {
	for (const child of childrenOf(node, 'metamagic')) {
		const grade = child.a?.grade;
		ctx.add('MetamagicLimit', innerText(child), {
			value: 0,
			rating: grade ? ctx.int(grade) : -1
		});
	}
});
