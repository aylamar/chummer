// SPDX-License-Identifier: GPL-3.0-or-later
// Chummer's filter operations: a tree of AND/OR/NOR/NAND nodes whose leaves compare a data node's
// children (<category>Shotguns</category>, <conceal operation="greaterthan">0</conceal>).
// Port of Chummer/Backend/Static/Extensions/XPathNavigatorExtensions.cs:
// ProcessFilterOperationNodeCoreAsync.
import type { XmlNodeJson } from '@chummer/data';
import { innerText } from './bonus.ts';

const elements = (n: XmlNodeJson | undefined) => n?.c ?? [];
const toInt = (s: string): number | undefined => (/^[+-]?\d+$/.test(s) ? Number(s) : undefined);

/** Compare one leaf text with the operation. Returns the result before NOT is applied. */
function compare(target: string, wanted: string, operation: string, invert: boolean): boolean {
	let inv = invert;
	switch (operation.toUpperCase()) {
		case 'DOESNOTEQUAL':
		case 'NOTEQUALS':
		case '!=':
		case '<>':
			return (target === wanted) !== !inv;
		case 'LIKE':
		case 'CONTAINS':
			return target.toLowerCase().includes(wanted.toLowerCase()) !== inv;
		case 'LESSTHAN':
			inv = !inv;
			return greater(target, wanted, true) !== inv;
		case 'LESSTHANEQUALS':
		case 'LESSTHANEQUALTO':
		case 'LESSTHANOREQUALS':
		case 'LESSTHANOREQUALTO':
			inv = !inv;
			return greater(target, wanted, false) !== inv;
		case 'GREATERTHAN':
		case '>':
			return greater(target, wanted, false) !== inv;
		case 'GREATERTHANEQUALS':
		case 'GREATERTHANOREQUALS':
		case 'GREATERTHANEQUALTO':
		case 'GREATERTHANOREQUALTO':
		case '>=':
			return greater(target, wanted, true) !== inv;
		default:
			return (target === wanted) !== inv;
	}
}

function greater(target: string, wanted: string, orEqual: boolean): boolean {
	const a = toInt(target);
	const b = toInt(wanted);
	if (a === undefined || b === undefined) return false;
	return orEqual ? a >= b : a > b;
}

/**
 * Whether `parent` passes the filter operations in `operation`'s children. `isOr` decides whether
 * one passing child is enough (OR) or every child must pass (AND).
 */
export function processFilterOperation(
	parent: XmlNodeJson | undefined,
	operation: XmlNodeJson | undefined,
	isOr: boolean
): boolean {
	if (!operation) return false;
	for (const child of elements(operation)) {
		const invert = child.a?.NOT !== undefined;
		let result = invert;
		switch (child.n.toUpperCase()) {
			case 'OR':
				result = processFilterOperation(parent, child, true) !== invert;
				break;
			case 'NOR':
				result = processFilterOperation(parent, child, true) === invert;
				break;
			case 'AND':
				result = processFilterOperation(parent, child, false) !== invert;
				break;
			case 'NAND':
				result = processFilterOperation(parent, child, false) === invert;
				break;
			case 'NONE':
				result = !parent !== invert;
				break;
			default: {
				if (!parent) break;
				const operationType = child.a?.operation ?? '==';
				const targets = elements(parent).filter((t) => t.n === child.n);
				if (operationType === 'exists') {
					result = targets.length > 0 !== invert;
					break;
				}
				const childOr = child.a?.OR !== undefined;
				const checkAll = child.a?.checktype === 'all';
				result = checkAll;
				const wanted = innerText(child).trim();
				for (const target of targets) {
					let sub = invert;
					if (elements(target).length > 0) {
						if (elements(child).length > 0)
							sub = processFilterOperation(target, child, childOr) !== invert;
					} else {
						const text = innerText(target).trim();
						if (!text || !wanted)
							sub =
								!text === !wanted && (operationType === '==' || operationType === 'equals')
									? !invert
									: invert;
						else sub = compare(text, wanted, operationType, invert);
					}
					if (checkAll) {
						if (!sub) {
							result = false;
							break;
						}
					} else if (sub) {
						result = true;
						break;
					}
				}
			}
		}
		if (isOr && result) return true;
		if (!isOr && !result) return false;
	}
	return !isOr;
}
