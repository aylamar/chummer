// SPDX-License-Identifier: GPL-3.0-or-later
// A character's copies of its campaign's contacts. The GM decides who they are and how well connected;
// the loyalty, notes and the rest belong to the character.
import type { Character } from '@chummer/engine';

type Contact = Character['contacts'][number];

/** What the GM keeps of a contact for all characters. */
export interface SharedContact {
	id: string;
	name: string;
	role: string;
	location: string;
	connection: number;
	group: boolean;
	/** For the players. */
	about: string;
}

/** One that is no longer the campaign's is the character's own, with what was known about it. */
function own(contact: Contact): Contact {
	const { about, ...c } = contact;
	delete c.campaignContact;
	return about ? { ...c, notes: [about, c.notes].filter(Boolean).join('\n\n') } : c;
}

/**
 * The document with its contacts as the campaign has them now. `held` are those of the character's
 * current campaign, by id.
 */
export function followCampaign(
	doc: Character,
	held: ReadonlyMap<string, SharedContact>
): Character {
	if (!doc.contacts.some((c) => c.campaignContact)) return doc;
	const contacts = doc.contacts.map((c) => {
		if (!c.campaignContact) return c;
		const now = held.get(c.campaignContact);
		if (!now) return own(c);
		const { name, role, location, connection, group, about } = now;
		return { ...c, name, role, location, connection, group, about: about || undefined };
	});
	return { ...doc, contacts };
}
