// SPDX-License-Identifier: GPL-3.0-or-later
// Mentor spirits and paragons: the bonus choices a mentor offers.
// Port of Chummer/Forms/Selection Forms/SelectMentorSpirit.cs: the choice lists built when a mentor
// is selected.
import { childNode, childNodes, textOf, type XmlNodeJson } from '@chummer/data';

export interface MentorChoiceLists {
	choice1: string[];
	choice2: string[];
}

/**
 * The choices a mentor offers. "Adept:" choices need an adept and "Magician:" choices a magician;
 * choices with set="2" go in the second list.
 */
export function mentorChoiceLists(
	node: XmlNodeJson | undefined,
	flags: { adept?: boolean; magician?: boolean }
): MentorChoiceLists {
	const lists: MentorChoiceLists = { choice1: [], choice2: [] };
	for (const c of childNodes(childNode(node, 'choices'), 'choice')) {
		const name = textOf(c, 'name') ?? '';
		if (!flags.adept && name.startsWith('Adept:')) continue;
		if (!flags.magician && name.startsWith('Magician:')) continue;
		(c.a?.set === '2' ? lists.choice2 : lists.choice1).push(name);
	}
	return lists;
}

/** The lists the player has to choose from: those with more than one option. */
export function mentorPrompts(
	node: XmlNodeJson | undefined,
	flags: { adept?: boolean; magician?: boolean }
): { label: string; key: 'choice1' | 'choice2'; options: string[] }[] {
	const lists = mentorChoiceLists(node, flags);
	return (['choice1', 'choice2'] as const)
		.filter((k) => lists[k].length > 1)
		.map((k) => ({ label: 'Choice', key: k, options: lists[k] }));
}

/**
 * The choices to store for a mentor: a list with one option takes it (Chummer shows it as a label
 * and uses it); a longer list needs one of its options in `answers`, in prompt order.
 */
export function resolveMentorChoices(
	node: XmlNodeJson | undefined,
	flags: { adept?: boolean; magician?: boolean },
	answers: string[]
): Record<string, string> | string {
	const lists = mentorChoiceLists(node, flags);
	const out: Record<string, string> = {};
	let i = 0;
	for (const k of ['choice1', 'choice2'] as const) {
		const options = lists[k];
		if (options.length === 1) out[k] = options[0]!;
		else if (options.length > 1) {
			const a = answers[i++];
			if (!a || !options.includes(a)) return `Choose one of: ${options.join('; ')}.`;
			out[k] = a;
		}
	}
	if (i < answers.length) return 'Too many choices for this mentor.';
	return out;
}
