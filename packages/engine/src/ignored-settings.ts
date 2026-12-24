// SPDX-License-Identifier: GPL-3.0-or-later
// Which options of an imported settings file the app does not apply yet, so that an import can say
// so instead of dropping them silently.
import { childNode, nodeText, RulesIndex, type DataRecord, type XmlNodeJson } from '@chummer/data';
import { buildSettings } from './build.ts';
import { newCharacter } from './character.ts';

/** Chummer's Standard setting, which every new settings file starts from. */
export const STANDARD_SETTING_ID = '223a11ff-80e0-428b-89a9-6ef1c243b8b6';

export interface IgnoredSetting {
	/** The option's element name, e.g. "restrictedcostmultiplier". */
	option: string;
	value: string;
	/** What Chummer's Standard setting has. */
	standard: string;
}

/**
 * Options that settings.xml leaves out, with the defaults of the fields in
 * Chummer/Backend/Character Settings/CharacterSettings.cs.
 */
const DEFAULTS: Record<string, string> = {
	contactpointsexpression: '{CHAUnaug} * 3',
	knowledgepointsexpression: '({INTUnaug} + {LOGUnaug}) * 2',
	essenceformat: '#,0.00',
	specializationsbreakskillgroups: 'True',
	essencemodifierpostexpression: '{Modifier}',
	liftlimitexpression: '{STR} * 15',
	carrylimitexpression: '{STR} * 10',
	encumbranceintervalexpression: '15',
	doencumbrancepenaltyphysicallimit: 'True',
	encumbrancepenaltyphysicallimit: '1',
	encumbrancepenaltymovementspeed: '1',
	encumbrancepenaltyagility: '1',
	encumbrancepenaltyreaction: '1',
	encumbrancepenaltywoundmodifier: '1',
	maxnumbermaxattributescreate: '1',
	maxskillratingcreate: '6',
	maxknowledgeskillratingcreate: '6',
	maxskillrating: '12',
	maxknowledgeskillrating: '12',
	maxmartialarts: '1',
	maxmartialtechniques: '5',
	nuyencarryover: '5000',
	karmatechnique: '5'
};

/** Handled elsewhere, only about how desktop Chummer looks, or read under a newer name. */
const SKIP = new Set([
	'id',
	'name',
	'gameplayoptionname',
	'books',
	'customdatadirectorynames',
	'buildmethod',
	'defaultbuild',
	'nuyenformat',
	'weightformat',
	'cyberlimbattributebonuscapoverride',
	'compiledspriteexpression',
	'nuyenperbp',
	'exceednegativequalitieslimit',
	'essencedecimals',
	'karmamaneuver',
	'usetotalvalueforcontacts',
	'freecontactsmultiplierenabled',
	'freekarmacontactsmultiplier',
	'usetotalvalueforknowledge',
	'freekarmaknowledgemultiplierenabled',
	'freekarmaknowledgemultiplier'
]);

const valueText = (n: XmlNodeJson | undefined) =>
	n?.c ? n.c.map(nodeText).join(', ') : nodeText(n).trim();
const same = (a: string, b: string) =>
	a.toLowerCase() === b.toLowerCase() || (!!a && !!b && Number(a) === Number(b));

/**
 * The options of `file` that differ from `standard` and that buildSettings does not read. An option
 * is read when giving the Standard setting the file's value changes the settings the engine builds
 * with, so this needs no list of supported options.
 */
export function ignoredSettings(file: DataRecord, standard: DataRecord): IgnoredSetting[] {
	const doc = newCharacter({
		buildMethod: 'Priority',
		metatype: { name: 'Human', category: 'Metahuman' },
		settings: standard.id
	});
	const built = (node: XmlNodeJson) =>
		JSON.stringify(
			buildSettings(
				doc,
				new RulesIndex({
					format: 1,
					books: [],
					enabledBooks: [],
					files: { 'settings.xml': { settings: [{ ...standard, node }] } }
				})
			)
		);
	const swap = (into: XmlNodeJson, option: XmlNodeJson): XmlNodeJson => ({
		...into,
		c: [...(into.c ?? []).filter((c) => c.n !== option.n), option]
	});
	const before = built(standard.node);
	const out: IgnoredSetting[] = [];
	const check = (
		options: readonly XmlNodeJson[],
		from: XmlNodeJson | undefined,
		wrap: (option: XmlNodeJson) => XmlNodeJson
	) => {
		for (const option of options) {
			if (SKIP.has(option.n) || option.n === 'karmacost') continue;
			const value = valueText(option);
			const stock = childNode(from, option.n);
			const usual = stock ? valueText(stock) : (DEFAULTS[option.n] ?? '');
			if (same(value, usual)) continue;
			// Off or zero is the default of everything DEFAULTS does not name.
			if (!stock && !(option.n in DEFAULTS) && /^(false|0)$/i.test(value)) continue;
			if (built(wrap(option)) === before)
				out.push({ option: option.n, value: value || 'none', standard: usual || 'none' });
		}
	};
	check(file.node.c ?? [], standard.node, (o) => swap(standard.node, o));
	const karma = childNode(standard.node, 'karmacost') ?? { n: 'karmacost' };
	check(childNode(file.node, 'karmacost')?.c ?? [], karma, (o) =>
		swap(standard.node, swap(karma, o))
	);
	return out;
}
