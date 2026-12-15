// SPDX-License-Identifier: GPL-3.0-or-later
// Life modules (Run Faster): modules and their versions from lifemodules.xml. A character keeps each
// chosen module as a quality of type LifeModule, like Chummer does.
import {
	childNode,
	childNodes,
	numberOf,
	textOf,
	type RulesIndex,
	type XmlNodeJson
} from '@chummer/data';

export const LIFE_MODULE_FILE = 'lifemodules.xml';

export interface LifeModuleChoice {
	/** Id of the module, or of the version when the module has versions. */
	id: string;
	name: string;
	/** The module's name, for a version. */
	module?: string;
	stage: string;
	karma: number;
	source: string;
	page: string;
}

/** The stages in order: Nationality, Formative Years and so on. */
export function lifeModuleStages(rules: RulesIndex): string[] {
	return [...(rules.bundle.files[LIFE_MODULE_FILE]?.stages ?? [])]
		.sort((a, b) => Number(a.node.a?.order ?? 0) - Number(b.node.a?.order ?? 0))
		.map((s) => s.name);
}

const modules = (rules: RulesIndex) => rules.bundle.files[LIFE_MODULE_FILE]?.modules ?? [];
const selectable = (n: XmlNodeJson) => textOf(n, 'selectable') !== 'False';

/**
 * Port of Chummer/Backend/Uniques/Quality.cs: GetNodeOverrideable. A version inherits every field
 * of its module that it does not set, except versions; the module's bonus children are appended
 * to the version's bonus.
 */
function overrideable(version: XmlNodeJson, module: XmlNodeJson): XmlNodeJson {
	const children = [...(version.c ?? [])];
	for (const node of module.c ?? []) {
		if (node.n === 'versions') continue;
		const own = children.findIndex((c) => c.n === node.n);
		if (own < 0) children.push(node);
		else if (node.n === 'bonus') {
			const bonus = children[own]!;
			children[own] = { ...bonus, c: [...(bonus.c ?? []), ...(node.c ?? [])] };
		}
	}
	return { ...version, c: children };
}

/** Every module and version that can be picked, optionally for one stage. */
export function lifeModuleChoices(rules: RulesIndex, stage?: string): LifeModuleChoice[] {
	const books = new Set(rules.bundle.enabledBooks);
	const out: LifeModuleChoice[] = [];
	for (const m of modules(rules)) {
		const node = m.node;
		const moduleStage = textOf(node, 'stage') ?? '';
		if (stage && moduleStage !== stage) continue;
		const versions = childNodes(childNode(node, 'versions'), 'version');
		const choice = (n: XmlNodeJson, module?: string): LifeModuleChoice => {
			const merged = module ? overrideable(n, node) : n;
			return {
				id: (textOf(n, 'id') ?? '').toLowerCase(),
				name: textOf(n, 'name') ?? '',
				module,
				stage: moduleStage,
				karma: numberOf(merged, 'karma'),
				source: textOf(merged, 'source') ?? '',
				page: textOf(merged, 'page') ?? ''
			};
		};
		if (!versions.length) {
			const c = choice(node);
			if (selectable(node) && (!books.size || !c.source || books.has(c.source))) out.push(c);
			continue;
		}
		for (const v of versions) {
			const c = choice(v, m.name);
			if (selectable(v) && (!books.size || !c.source || books.has(c.source))) out.push(c);
		}
	}
	return out;
}

/** The effective record of a module or version by id (or name), with its module merged in. */
export function lifeModuleNode(rules: RulesIndex, idOrName: string): XmlNodeJson | undefined {
	const key = idOrName.toLowerCase();
	const match = (n: XmlNodeJson) =>
		(textOf(n, 'id') ?? '').toLowerCase() === key || textOf(n, 'name') === idOrName;
	for (const m of modules(rules)) {
		if (match(m.node)) return m.node;
		for (const v of childNodes(childNode(m.node, 'versions'), 'version'))
			if (match(v)) return overrideable(v, m.node);
	}
	return undefined;
}

export interface LifeModulePrompt {
	label: string;
	options: string[];
}

/**
 * The choices a module asks for when it is added, in order: attributes from <attributelevel>
 * options and skills from <selectskill limittoskill>. Their answers are stored, comma separated,
 * as the module's extra.
 * CHUMMER: <skilllevel> and <skillgrouplevel> with <options> but no name are not applied by
 * Chummer (AddImprovementCollection logs an error), so they ask nothing here either.
 */
export function lifeModulePrompts(node: XmlNodeJson | undefined): LifeModulePrompt[] {
	const out: LifeModulePrompt[] = [];
	for (const b of childNode(node, 'bonus')?.c ?? []) {
		if (b.n === 'attributelevel' && !textOf(b, 'name')) {
			const options = (childNode(b, 'options')?.c ?? [])
				.map((o) => o.t ?? '')
				.filter((o) => o && o !== 'ESS');
			if (options.length > 1) out.push({ label: 'Attribute', options });
		}
		if (b.n === 'selectskill' && b.a?.limittoskill)
			out.push({ label: 'Skill', options: b.a.limittoskill.split(',').map((s) => s.trim()) });
	}
	return out;
}
