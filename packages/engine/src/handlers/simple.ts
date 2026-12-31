// SPDX-License-Identifier: GPL-3.0-or-later
// Bonus handlers that create one improvement with no name. Generated from the handlers in
// Chummer/Backend/Improvements/AddImprovementCollection.cs whose whole body is
//   CreateImprovement(string.Empty, ..., ImprovementType.X, _strUnique[, ValueToDec(InnerText)]).
import { innerText, registerHandler } from '../bonus.ts';
import type { ImprovementType } from '../improvement-types.ts';

/** Element name to improvement type, with the element's text as the value. */
export const VALUE_HANDLERS: Record<string, ImprovementType> = {
	surprise: 'Surprise',
	spellresistance: 'SpellResistance',
	mentalmanipulationresist: 'MentalManipulationResist',
	physicalmanipulationresist: 'PhysicalManipulationResist',
	manaillusionresist: 'ManaIllusionResist',
	physicalillusionresist: 'PhysicalIllusionResist',
	detectionspellresist: 'DetectionSpellResist',
	directmanaspellresist: 'DirectManaSpellResist',
	directphysicalspellresist: 'DirectPhysicalSpellResist',
	decreasebodresist: 'DecreaseBODResist',
	decreaseagiresist: 'DecreaseAGIResist',
	decreaserearesist: 'DecreaseREAResist',
	decreasestrresist: 'DecreaseSTRResist',
	decreasecharesist: 'DecreaseCHAResist',
	decreaseintresist: 'DecreaseINTResist',
	decreaselogresist: 'DecreaseLOGResist',
	decreasewilresist: 'DecreaseWILResist',
	nuyenmaxbp: 'NuyenMaxBP',
	unarmeddv: 'UnarmedDV',
	unarmedap: 'UnarmedAP',
	unarmedreach: 'UnarmedReach',
	initiative: 'Initiative',
	initiativediceadd: 'InitiativeDiceAdd',
	matrixinitiative: 'MatrixInitiative',
	matrixinitiativediceadd: 'MatrixInitiativeDice',
	genetechcostmultiplier: 'GenetechCostMultiplier',
	genetechessmultiplier: 'GenetechEssMultiplier',
	basicbiowareessmultiplier: 'BasicBiowareEssCost',
	biowareessmultiplier: 'BiowareEssCost',
	biowaretotalessmultiplier: 'BiowareTotalEssMultiplier',
	cyberwareessmultiplier: 'CyberwareEssCost',
	cyberwaretotalessmultiplier: 'CyberwareTotalEssMultiplier',
	biowareessmultipliernonretroactive: 'BiowareEssCostNonRetroactive',
	biowaretotalessmultipliernonretroactive: 'BiowareTotalEssMultiplierNonRetroactive',
	cyberwareessmultipliernonretroactive: 'CyberwareEssCostNonRetroactive',
	cyberwaretotalessmultipliernonretroactive: 'CyberwareTotalEssMultiplierNonRetroactive',
	trustfund: 'TrustFund',
	nativelanguagelimit: 'NativeLanguageLimit',
	freepositivequalities: 'FreePositiveQualities',
	freenegativequalities: 'FreeNegativeQualities',
	freespiritpowerpoints: 'FreeSpiritPowerPoints',
	adeptpowerpoints: 'AdeptPowerPoints',
	armorencumbrancepenalty: 'ArmorEncumbrancePenalty',
	damageresistance: 'DamageResistance',
	judgeintentions: 'JudgeIntentions',
	judgeintentionsoffense: 'JudgeIntentionsOffense',
	judgeintentionsdefense: 'JudgeIntentionsDefense',
	composure: 'Composure',
	liftandcarry: 'LiftAndCarry',
	memory: 'Memory',
	fatigueresist: 'FatigueResist',
	radiationresist: 'RadiationResist',
	sonicresist: 'SonicResist',
	toxincontactresist: 'ToxinContactResist',
	toxiningestionresist: 'ToxinIngestionResist',
	toxininhalationresist: 'ToxinInhalationResist',
	toxininjectionresist: 'ToxinInjectionResist',
	pathogencontactresist: 'PathogenContactResist',
	pathogeningestionresist: 'PathogenIngestionResist',
	pathogeninhalationresist: 'PathogenInhalationResist',
	pathogeninjectionresist: 'PathogenInjectionResist',
	physiologicaladdictionfirsttime: 'PhysiologicalAddictionFirstTime',
	psychologicaladdictionfirsttime: 'PsychologicalAddictionFirstTime',
	physiologicaladdictionalreadyaddicted: 'PhysiologicalAddictionAlreadyAddicted',
	psychologicaladdictionalreadyaddicted: 'PsychologicalAddictionAlreadyAddicted',
	stuncmrecovery: 'StunCMRecovery',
	physicalcmrecovery: 'PhysicalCMRecovery',
	concealability: 'Concealability',
	drainresist: 'DrainResistance',
	fadingresist: 'FadingResistance',
	notoriety: 'Notoriety',
	streetcred: 'StreetCred',
	streetcredmultiplier: 'StreetCredMultiplier',
	complexformlimit: 'ComplexFormLimit',
	spelllimit: 'SpellLimit',
	throwrange: 'ThrowRange',
	throwrangestr: 'ThrowRangeSTR',
	throwstr: 'ThrowSTR',
	essencepenalty: 'EssencePenalty',
	essencepenaltyt100: 'EssencePenaltyT100',
	essencepenaltymagonlyt100: 'EssencePenaltyMAGOnlyT100',
	essencepenaltyresonlyt100: 'EssencePenaltyRESOnlyT100',
	essencepenaltydeponlyt100: 'EssencePenaltyDEPOnlyT100',
	specialattburnmultiplier: 'SpecialAttBurn',
	specialatttotalburnmultiplier: 'SpecialAttTotalBurnMultiplier',
	essencemax: 'EssenceMax',
	publicawareness: 'PublicAwareness',
	metageniclimit: 'MetageneticLimit',
	specialmodificationlimit: 'SpecialModificationLimit',
	contactkarma: 'ContactKarmaDiscount',
	contactkarmaminimum: 'ContactKarmaMinimum',
	astralreputation: 'AstralReputation'
};

/** Element name to improvement type, with no value (a switch). */
export const FLAG_HANDLERS: Record<string, ImprovementType> = {
	reflexrecorderoptimization: 'ReflexRecorderOptimization',
	unarmeddvphysical: 'UnarmedDVPhysical',
	friendsinhighplaces: 'FriendsInHighPlaces',
	excon: 'ExCon',
	mademan: 'MadeMan',
	fame: 'Fame',
	erased: 'Erased',
	overclocker: 'Overclocker',
	ambidextrous: 'Ambidextrous',
	toxincontactimmune: 'ToxinContactImmune',
	toxiningestionimmune: 'ToxinIngestionImmune',
	toxininhalationimmune: 'ToxinInhalationImmune',
	toxininjectionimmune: 'ToxinInjectionImmune',
	pathogencontactimmune: 'PathogenContactImmune',
	pathogeningestionimmune: 'PathogenIngestionImmune',
	pathogeninhalationimmune: 'PathogenInhalationImmune',
	pathogeninjectionimmune: 'PathogenInjectionImmune',
	addesstostuncmrecovery: 'AddESStoStunCMRecovery',
	addesstophysicalcmrecovery: 'AddESStoPhysicalCMRecovery',
	quickeningmetamagic: 'QuickeningMetamagic',
	ignorecmpenaltystun: 'IgnoreCMPenaltyStun',
	ignorecmpenaltyphysical: 'IgnoreCMPenaltyPhysical',
	cyborgessence: 'CyborgEssence',
	magicianswaydiscount: 'MagiciansWayDiscount',
	burnoutsway: 'BurnoutsWay',
	cyberadeptdaemon: 'CyberadeptDaemon',
	allowspritefettering: 'AllowSpriteFettering',
	enablecyberzombie: 'EnableCyberzombie',
	disablebioware: 'DisableBioware'
};

for (const [name, type] of Object.entries(VALUE_HANDLERS))
	registerHandler(name, (node, ctx) => ctx.add(type, '', { value: ctx.dec(innerText(node)) }));
for (const [name, type] of Object.entries(FLAG_HANDLERS))
	registerHandler(name, (_node, ctx) => ctx.add(type));

/**
 * Element name to improvement type, with the element's text as the improved name. Ports of the
 * AddImprovementCollection handlers whose body is CreateImprovement(InnerText, ..., Type, unique).
 */
export const NAME_HANDLERS: Record<string, ImprovementType> = {
	skilldisable: 'SkillDisable',
	skillenablemovement: 'SkillEnableMovement',
	skillgroupdisable: 'SkillGroupDisable',
	skillgroupcategorydisable: 'SkillGroupCategoryDisable',
	blockskillcategorydefaulting: 'BlockSkillCategoryDefault',
	allowskilldefaulting: 'AllowSkillDefault',
	disablequality: 'DisableQuality',
	freequality: 'FreeQuality',
	allowspellrange: 'AllowSpellRange',
	attributemaxclamp: 'AttributeMaxClamp'
};
for (const [name, type] of Object.entries(NAME_HANDLERS))
	registerHandler(name, (node, ctx) => ctx.add(type, innerText(node)));

/** Port of AddImprovementCollection.disablecyberwaregrade and disablebiowaregrade. */
for (const [name, type] of [
	['disablecyberwaregrade', 'DisableCyberwareGrade'],
	['disablebiowaregrade', 'DisableBiowareGrade']
] as const)
	registerHandler(name, (node, ctx) => ctx.add(type, innerText(node), { uniqueName: name }));

/** Port of AddImprovementCollection.adapsin. */
registerHandler('adapsin', (_node, ctx) => ctx.add('Adapsin', '', { uniqueName: 'adapsin' }));

/**
 * Port of AddImprovementCollection.limitspellcategory, allowspellcategory, limitspelldescriptor
 * and blockspelldescriptor, for a named category or descriptor. CHUMMER: with no text Chummer
 * asks for one; that prompt is not ported.
 */
for (const [name, type] of [
	['limitspellcategory', 'LimitSpellCategory'],
	['allowspellcategory', 'AllowSpellCategory'],
	['limitspelldescriptor', 'LimitSpellDescriptor'],
	['blockspelldescriptor', 'BlockSpellDescriptor']
] as const)
	registerHandler(name, (node, ctx) => {
		const text = innerText(node);
		if (text) ctx.add(type, text);
		else ctx.warn(`${name} with no category is not supported.`);
	});
