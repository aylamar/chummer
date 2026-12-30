// SPDX-License-Identifier: GPL-3.0-or-later
// The page after logging in, which each user can choose on their account page. A choice that no
// longer works, such as a character that was deleted, falls back to Home.
import { desc, eq, sql } from 'drizzle-orm';
import { remembersPages } from '#lib/settings.ts';
import { listCampaigns, viewCampaign } from './campaigns.ts';
import { getCharacter, listCharacters, type Viewer } from './characters.ts';
import * as schema from './db/schema.ts';
import { safeNext } from './guards.ts';
import { getNote } from './notes.ts';
import { getSettings } from './user-settings.ts';
import type { AppDb } from './users.ts';

const { campaigns, userSettings: settings } = schema;
const HOME = '/';
const MAX_PAGE = 500;

/** `/characters/<id>/...` as its section, id and the page below it. "new" is not an id. */
function parts(page: string) {
	const [, section, id, below] = page.split(/[?#]/)[0].split('/');
	return { section, id: id === 'new' || id === 'invite' ? undefined : id, below };
}

/** Pages that would be odd to come back to: logging out, for one, is on the account page. */
const SKIP = ['account', 'login', 'logout', 'signup', 'setup', 'share', 'api', 'healthz'];

/** Remember what a user has open, if their start page depends on it. */
export async function rememberPage(db: AppDb, userId: string, page: unknown) {
	if (typeof page !== 'string' || page.length > MAX_PAGE || safeNext(page, '') !== page) return;
	const { section, id } = parts(page);
	if (SKIP.includes(section) || page.startsWith('/campaigns/invite/')) return;
	if (!remembersPages((await getSettings(db, userId)).start)) return;
	const seen: schema.Visited = { page };
	if (section === 'characters' && id) seen.character = id;
	if (section === 'campaigns' && id) seen.campaign = id;
	await db
		.update(settings)
		.set({ visited: sql`${settings.visited} || ${JSON.stringify(seen)}::jsonb` })
		.where(eq(settings.userId, userId));
}

/** Whether a page that was open before can still be opened. */
async function stillThere(db: AppDb, me: Viewer, page: string): Promise<boolean> {
	const { section, id, below } = parts(page);
	if (section === 'admin') return me.role === 'admin';
	if (!id) return true;
	if (section === 'characters') return !!(await getCharacter(db, me, id));
	if (section === 'notes') return id === 'trash' || !!(await getNote(db, me, id));
	if (section === 'campaigns') {
		const campaign = await viewCampaign(db, me, id);
		return !!campaign && (campaign.manages || (below !== 'gm' && below !== 'time'));
	}
	return true;
}

async function startPage(db: AppDb, me: Viewer): Promise<string> {
	const { start, visited } = await getSettings(db, me.id);
	switch (start) {
		case 'characters':
			return '/characters';
		case 'character': {
			if (visited.character && (await getCharacter(db, me, visited.character)))
				return `/characters/${visited.character}`;
			// None opened yet, or it is gone: the one changed last.
			const [latest] = await listCharacters(db, me, { limit: 1 });
			return latest ? `/characters/${latest.id}` : HOME;
		}
		case 'campaign': {
			if (visited.campaign && (await viewCampaign(db, me, visited.campaign)))
				return `/campaigns/${visited.campaign}`;
			const own = (await listCampaigns(db, me)).find((c) => c.gmId === me.id || c.mine.length);
			return own ? `/campaigns/${own.id}` : HOME;
		}
		case 'gm': {
			const run = await db
				.select({ id: campaigns.id })
				.from(campaigns)
				.where(eq(campaigns.gmId, me.id))
				.orderBy(desc(campaigns.createdAt));
			const at = run.find((c) => c.id === visited.campaign) ?? run[0];
			return at ? `/campaigns/${at.id}/gm` : HOME;
		}
		case 'last':
			return visited.page && (await stillThere(db, me, visited.page)) ? visited.page : HOME;
		default:
			return HOME;
	}
}

/** Where to go after logging in: the page that asked for it, or else the user's start page. */
export async function afterLogin(db: AppDb, userId: string, next: string | null): Promise<string> {
	const asked = safeNext(next, '');
	if (asked) return asked;
	const [me] = await db
		.select({ id: schema.user.id, role: schema.user.role })
		.from(schema.user)
		.where(eq(schema.user.id, userId));
	return me ? startPage(db, me) : HOME;
}

export const runsCampaign = async (db: AppDb, userId: string) =>
	(await db.select({ id: campaigns.id }).from(campaigns).where(eq(campaigns.gmId, userId)).limit(1))
		.length > 0;
