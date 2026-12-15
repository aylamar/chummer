// SPDX-License-Identifier: GPL-3.0-or-later
//
// Chummer's custom data merge: override_*, custom_* and amend_* files applied to a base data file.
// Port of Chummer/Backend/Static/Managers/XmlManager.cs: DoProcessCustomDataFiles,
// AmendNodeChildren and StripAmendAttributesRecursively.

import {
	type XDocument,
	type XElement,
	type XNode,
	appendChild,
	child,
	cloneNode,
	elementChildren,
	getAttr,
	removeAttr,
	removeChild,
	replaceChild,
	rootOf,
	setChildren,
	textOf
} from './dom.ts';
import { selectElements, selectNodes, selectSingle, xpathLiteral } from './xpath.ts';

export type CustomFileKind = 'override' | 'custom' | 'amend';

export interface CustomFile {
	/** File name, e.g. amend_cyberware.xml. Used for its kind and in reports. */
	name: string;
	doc: XDocument;
}

export interface MergeIssue {
	file: string;
	kind: 'unmatched' | 'invalid-regex' | 'error';
	/** The XPath the operation targeted, or a description. */
	target: string;
	message?: string;
}

export interface MergeReport {
	/** True when any custom file changed the document. */
	changed: boolean;
	issues: MergeIssue[];
}

/** The kind of a custom data file from its name, or undefined for other files. */
export function customFileKind(fileName: string): CustomFileKind | undefined {
	const base = fileName.split(/[\\/]/).pop() ?? fileName;
	if (base.startsWith('override_')) return 'override';
	if (base.startsWith('custom_')) return 'custom';
	if (base.startsWith('amend_')) return 'amend';
	return undefined;
}

/**
 * The data file a custom file targets: amend_cyberware.xml and custom_foo_cyberware.xml both
 * target cyberware.xml, because Chummer matches custom files with the pattern `*_<file>`.
 */
export function customFileTargets(fileName: string, dataFileName: string): boolean {
	const base = fileName.split(/[\\/]/).pop() ?? fileName;
	return customFileKind(base) !== undefined && base.endsWith('_' + dataFileName);
}

/** `[id = '...']`-style filter built from an element's id, or failing that, its name. */
function idOrNameFilter(el: XElement): string {
	const id = child(el, 'id');
	if (id) return 'id = ' + xpathLiteral(textOf(id));
	const name = child(el, 'name');
	if (name) return 'name = ' + xpathLiteral(textOf(name));
	return '';
}

/** Extra ` and x = '...'` clauses for children marked isidnode="True". */
function isIdNodeFilters(el: XElement): string[] {
	return elementChildren(el)
		.filter((c) => getAttr(c, 'isidnode') === 'True')
		.map((c) => `${c.name} = ${xpathLiteral(textOf(c))}`);
}

/** Port of XmlManager.DoProcessCustomDataFiles, override_ section. */
function applyOverride(data: XDocument, file: CustomFile, report: MergeReport): void {
	for (const section of elementChildren(rootOf(file.doc))) {
		for (const item of elementChildren(section)) {
			const filter = [idOrNameFilter(item), ...isIdNodeFilters(item)].filter(Boolean).join(' and ');
			if (!filter) continue;
			const xpath = `/chummer/${section.name}/${item.name}[${filter}]`;
			const target = selectSingle(xpath, data);
			if (target && target.type === 'element') {
				setChildren(target, item.children);
				report.changed = true;
			} else report.issues.push({ file: file.name, kind: 'unmatched', target: xpath });
		}
	}
}

/** Port of XmlManager.DoProcessCustomDataFiles, custom_ section. */
function applyCustom(data: XDocument, file: CustomFile, report: MergeReport): void {
	const dataRoot = rootOf(data);
	for (const original of elementChildren(rootOf(file.doc))) {
		const section = cloneNode(original);
		// Drop items that already exist, so we never end up with two items with the same id/name.
		for (const item of elementChildren(section)) {
			const filter = idOrNameFilter(item);
			if (!filter) continue;
			const parentFilter = section.attrs
				.map(([k, v]) => `@${k} = ${xpathLiteral(v)}`)
				.join(' and ');
			const xpath = parentFilter
				? `/chummer/${section.name}[${parentFilter}]/${item.name}[${filter}]`
				: `/chummer/${section.name}/${item.name}[${filter}]`;
			if (selectSingle(xpath, data)) removeChild(section, item);
		}
		const existing = child(dataRoot, section.name);
		if (existing) {
			// CHUMMER: merge into the existing section only when its attributes match exactly;
			// otherwise nothing is added (the C# skips the else branch in that case).
			const sameAttrs =
				existing.attrs.length === section.attrs.length &&
				existing.attrs.every(([k, v]) => getAttr(section, k) === v);
			if (sameAttrs) for (const c of [...section.children]) appendChild(existing, cloneNode(c));
		} else {
			appendChild(dataRoot, section);
		}
		report.changed = true;
	}
}

/** Port of XmlManager.StripAmendAttributesRecursively. */
function stripAmendAttributes(el: XElement): void {
	for (const a of ['amendoperation', 'addifnotfound', 'regexpattern', 'xpathfilter', 'isidnode'])
		removeAttr(el, a);
	for (const c of elementChildren(el)) stripAmendAttributes(c);
}

const importNode = (el: XElement, deep = true): XElement => cloneNode(el, deep);

interface AmendState {
	data: XDocument;
	file: string;
	report: MergeReport;
	/** Above zero while recursing below a node that matched nothing, so only that node is reported. */
	quiet?: number;
}

function unmatched(state: AmendState, target: string): void {
	if (!state.quiet) state.report.issues.push({ file: state.file, kind: 'unmatched', target });
}

/**
 * Port of XmlManager.AmendNodeChildren. Applies one amending node to every node that matches
 * `xpath + "/" + name + filter`, recursing into children for the recurse operation.
 */
export function amendNodeChildren(
	state: AmendState,
	amending: XElement,
	xpath: string,
	extraNodesToAddIfNotFound?: [XElement, string][]
): boolean {
	const { data, report } = state;
	let changed = false;
	let filter = '';
	let addIfNotFoundPresent = false;
	let addIfNotFound = false;

	removeAttr(amending, 'isidnode');
	let operation = (removeAttr(amending, 'amendoperation') ?? '').toUpperCase();
	const custom = removeAttr(amending, 'xpathfilter');
	const parts: string[] = [];
	if (custom !== undefined) {
		parts.push(custom);
	} else {
		const id = child(amending, 'id');
		if (id) parts.push('id = ' + xpathLiteral(textOf(id)));
		else {
			const name = child(amending, 'name');
			// A few data files use a bare <name> as a list entry, so only treat it as an id when
			// there are other children or the operation is remove.
			if (
				name &&
				(operation === 'REMOVE' || elementChildren(amending).some((c) => c.name !== 'name'))
			)
				parts.push('name = ' + xpathLiteral(textOf(name)));
		}
		parts.push(...isIdNodeFilters(amending));
	}
	if (parts.length) filter = `[${parts.join(' and ')}]`;

	const addAttr = removeAttr(amending, 'addifnotfound');
	if (addAttr !== undefined) {
		addIfNotFoundPresent = true;
		addIfNotFound = addAttr.trim().toLowerCase() === 'true';
	}
	const regexPattern = removeAttr(amending, 'regexpattern') ?? '';

	if (operation === 'ADDNODE') {
		const parents = selectElements(xpath, data);
		for (const p of parents) appendChild(p, importNode(amending));
		if (!parents.length) unmatched(state, xpath);
		return parents.length > 0;
	}

	const newXPath = `${xpath}/${amending.name}${filter}`;
	let toEdit: XElement[];
	try {
		toEdit = selectElements(newXPath, data);
	} catch (e) {
		report.issues.push({
			file: state.file,
			kind: 'error',
			target: newXPath,
			message: (e as Error).message
		});
		return false;
	}

	const elementKids =
		operation === '' || operation === 'RECURSE' ? elementChildren(amending) : undefined;

	let regex: RegExp | undefined;
	switch (operation) {
		case 'REMOVE':
		case 'REPLACE':
		case 'APPEND':
			break;
		case 'REGEXREPLACE':
			if (!regexPattern.trim()) {
				operation = 'REPLACE';
				break;
			}
			try {
				regex = new RegExp(dotnetToJsRegex(regexPattern), 'g');
			} catch (e) {
				report.issues.push({
					file: state.file,
					kind: 'invalid-regex',
					target: newXPath,
					message: (e as Error).message
				});
				return false;
			}
			break;
		case 'RECURSE':
			if (elementKids?.length) break;
		// falls through
		default:
			if (elementKids?.length) operation = 'RECURSE';
			else if (toEdit.length === 0) operation = 'APPEND';
			else {
				operation = 'REPLACE';
				if (!addIfNotFoundPresent) addIfNotFound = true;
			}
	}

	if (toEdit.length > 0 || (operation === 'RECURSE' && !addIfNotFound)) {
		if (operation === 'RECURSE') {
			if (elementKids?.length) {
				if (!extraNodesToAddIfNotFound?.length && toEdit.length > 0) {
					for (const c of elementKids) changed = amendNodeChildren(state, c, newXPath);
				} else {
					const list = extraNodesToAddIfNotFound ?? [];
					const mine: [XElement, string] = [amending, xpath];
					list.push(mine);
					const missing = toEdit.length === 0;
					if (missing) {
						unmatched(state, newXPath);
						state.quiet = (state.quiet ?? 0) + 1;
					}
					for (const c of elementKids) changed = amendNodeChildren(state, c, newXPath, list);
					if (missing) state.quiet! -= 1;
					const idx = list.indexOf(mine);
					if (idx >= 0) list.splice(idx, 1);
				}
			}
		} else {
			for (const target of toEdit) {
				const parent = target.parent;
				if (operation === 'REMOVE') {
					if (parent) removeChild(parent, target);
				} else if (operation === 'APPEND') {
					if (amending.children.length) {
						for (const c of amending.children) {
							if (c.type === 'comment') continue;
							if (c.type === 'text' || c.type === 'cdata') {
								const existing = target.children.find((x) => x.type === c.type);
								if (existing && existing.type !== 'element') {
									existing.value += c.value;
									continue;
								}
							}
							if (c.type === 'element') stripAmendAttributes(c);
							appendChild(target, cloneNode(c));
						}
					} else if (target.children.length) {
						for (const gp of selectElements(xpath, data)) {
							stripAmendAttributes(amending);
							appendChild(gp, importNode(amending));
						}
					}
				} else if (operation === 'REPLACE') {
					stripAmendAttributes(amending);
					if (parent && parent.type === 'element')
						replaceChild(parent, importNode(amending), target);
				} else if (operation === 'REGEXREPLACE' && regex) {
					regexReplace(target, amending, regex);
				}
			}
			if (addIfNotFound) {
				const parents = selectElements(xpath, data);
				if (parents.length > toEdit.length) {
					stripAmendAttributes(amending);
					for (const p of parents) {
						if (!selectSingle(amending.name + filter, p)) appendChild(p, importNode(amending));
					}
				}
			}
			changed = true;
		}
	} else if (
		operation === 'APPEND' ||
		(addIfNotFound && (operation === 'RECURSE' || operation === 'REPLACE'))
	) {
		// We recursed into nodes that do not exist in the base document; recreate them.
		if (extraNodesToAddIfNotFound?.length && !filter) {
			for (const [node, path] of extraNodesToAddIfNotFound) {
				for (const p of selectElements(path, data)) appendChild(p, importNode(node, false));
			}
			extraNodesToAddIfNotFound.length = 0;
		}
		const parents = selectElements(xpath, data);
		if (parents.length) {
			stripAmendAttributes(amending);
			for (const p of parents) appendChild(p, importNode(amending));
			changed = true;
		} else unmatched(state, newXPath);
	} else {
		unmatched(state, newXPath);
	}
	return changed;
}

function regexReplace(target: XElement, amending: XElement, regex: RegExp): void {
	const replace = (s: string, replacement: string) =>
		s.replace(regex, dotnetReplacement(replacement));
	if (amending.children.length) {
		for (const c of amending.children) {
			if (c.type !== 'text' && c.type !== 'cdata') continue;
			const t = target.children.find((x) => x.type === c.type);
			if (t && t.type !== 'element') t.value = replace(t.value, c.value);
		}
	} else {
		const t = target.children.find((x) => x.type === 'text');
		if (t && t.type === 'text') t.value = replace(t.value, '');
	}
}

/** .NET regex syntax that differs from JavaScript: named groups (?<n>) work in both. */
export function dotnetToJsRegex(pattern: string): string {
	return pattern.replace(/\(\?'([A-Za-z_]\w*)'/g, '(?<$1>');
}

/** .NET replacement strings use ${name} and $1 like JS; escape a lone $ that JS would treat differently. */
export function dotnetReplacement(r: string): string {
	return r.replace(/\$\{([A-Za-z_]\w*)\}/g, '$<$1>');
}

/** Port of XmlManager.DoProcessCustomDataFiles, amend_ section. */
function applyAmend(data: XDocument, file: CustomFile, report: MergeReport): void {
	const state: AmendState = { data, file: file.name, report };
	for (const node of elementChildren(rootOf(file.doc))) {
		// Work on a copy so the source document can be reused.
		if (amendNodeChildren(state, cloneNode(node), '/chummer')) report.changed = true;
	}
}

/**
 * Apply custom data files to a base data document, in Chummer's order: every override_ file,
 * then every custom_ file, then every amend_ file, each group in the order given. The data
 * document is modified in place.
 */
export function applyCustomFiles(data: XDocument, files: CustomFile[]): MergeReport {
	const report: MergeReport = { changed: false, issues: [] };
	const run = (kind: CustomFileKind, fn: (d: XDocument, f: CustomFile, r: MergeReport) => void) => {
		for (const f of files) {
			if (customFileKind(f.name) !== kind) continue;
			try {
				fn(data, f, report);
			} catch (e) {
				report.issues.push({
					file: f.name,
					kind: 'error',
					target: f.name,
					message: (e as Error).message
				});
			}
		}
	};
	run('override', applyOverride);
	run('custom', applyCustom);
	run('amend', applyAmend);
	return report;
}

// Re-exported for callers that need to inspect nodes without importing dom.ts.
export type { XElement, XNode };
export { selectNodes };
