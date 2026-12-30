// SPDX-License-Identifier: GPL-3.0-or-later
// Test helper: runs the app's own route handlers against a per-file test schema. The real database,
// auth and pack storage modules are used; only the environment and the request event are stand-ins.
// Every test file that imports a route needs these two lines, which Vitest moves to the top:
//
//   vi.mock('$app/env/private', async () => (await import('#lib/server/test-app.ts')).env);
//   vi.mock('$app/server', async () => (await import('#lib/server/test-app.ts')).appServer);
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isHttpError, isRedirect } from '@sveltejs/kit';
import { strToU8, zipSync } from 'fflate';
import { importCharacters } from './characters.ts';
import * as schema from './db/schema.ts';
import { TEST_DATABASE_URL } from './db/test-db.ts';
import type { AppUser } from './guards.ts';
import { importPackUpload } from './rules/packs.ts';
import { createRuleset } from './rules/rulesets.ts';
import { PackStorage } from './rules/storage.ts';
import { createTestAuth } from './test-auth.ts';
import { createAccount, type RegistrationMode, type Role } from './users.ts';

const t = await createTestAuth();
export const db = t.db;

const url = new URL(TEST_DATABASE_URL);
url.searchParams.set('search_path', t.schemaName);
const dataDir = mkdtempSync(join(tmpdir(), 'chummer-app-'));

/** Stands in for $app/env/private. Tests may change a value; the routes see it at once. */
export const env = {
	DATABASE_URL: url.href,
	ORIGIN: 'http://localhost:4173',
	BETTER_AUTH_SECRET: 'test-secret-test-secret-test-secret-xyz',
	DATA_DIR: dataDir,
	STORAGE_QUOTA_MB: 500,
	REGISTRATION: 'invite' as RegistrationMode,
	ADMIN_USERNAME: undefined as string | undefined,
	ADMIN_PASSWORD: undefined as string | undefined
};

/** The cookies set by the latest call, by name. */
export const cookies = new Map<string, string>();
/** Stands in for $app/server: Better Auth sets its cookies through the request event. */
export const appServer = {
	getRequestEvent: () => ({
		cookies: { set: (name: string, value: string) => void cookies.set(name, value) }
	})
};

/** Call in afterAll. Closes the app's own connection too. */
export async function cleanup() {
	const { client } = await import('./db/index.ts');
	await client.end();
	await t.cleanup();
	rmSync(dataDir, { recursive: true, force: true });
}

type Field = string | File;

export interface CallOptions {
	user?: AppUser;
	/** Request headers, such as those of signIn(). */
	headers?: Record<string, string>;
	params?: Record<string, string>;
	/** Path and query string. */
	url?: string;
	/** Form fields to post; a list posts the field several times. */
	form?: Record<string, Field | Field[]>;
	/** JSON to post. A string is sent as it is. */
	json?: unknown;
	address?: string;
}

/** A request event as the handlers read it. */
export function requestEvent(o: CallOptions = {}) {
	const target = new URL(o.url ?? '/', env.ORIGIN);
	const init: RequestInit = { headers: o.headers };
	if (o.form) {
		const body = new FormData();
		for (const [k, v] of Object.entries(o.form)) for (const x of [v].flat()) body.append(k, x);
		Object.assign(init, { method: 'POST', body });
	} else if (o.json !== undefined)
		Object.assign(init, {
			method: 'POST',
			body: typeof o.json === 'string' ? o.json : JSON.stringify(o.json)
		});
	return {
		locals: { user: o.user } as App.Locals,
		params: o.params ?? {},
		url: target,
		request: new Request(target, init),
		getClientAddress: () => o.address ?? '192.0.2.1',
		setHeaders: () => {}
	};
}

/**
 * Run a load function, action or endpoint. A redirect or error it throws comes back as
 * `{ redirect }` or `{ error, message }`; anything else it throws fails the test.
 */
export async function call(handler: unknown, o: CallOptions = {}): Promise<unknown> {
	cookies.clear();
	try {
		return await (handler as (event: unknown) => unknown)(requestEvent(o));
	} catch (e) {
		if (isRedirect(e)) return { redirect: e.location };
		if (isHttpError(e)) return { error: e.status, message: e.body.message };
		throw e;
	}
}

export const PASSWORD = 'correct horse';

/** Create an account and sign it in: what a route needs to act as that user. */
export async function signedIn(username: string, role: Role = 'user') {
	const { id } = await createAccount(t.auth, { username, password: PASSWORD, role });
	const res = await t.auth.api.signInUsername({
		body: { username, password: PASSWORD },
		asResponse: true
	});
	const cookie = res.headers
		.getSetCookie()
		.map((c) => c.split(';')[0])
		.join('; ');
	return { user: { id, role, username } as AppUser, headers: { cookie } };
}

export const auditActions = async () =>
	(await db.select({ action: schema.auditLog.action }).from(schema.auditLog)).map((r) => r.action);

// ---------------------------------------------------------------- rules and characters

const attribute = (a: string) => `<${a}min>1</${a}min><${a}max>6</${a}max><${a}aug>10</${a}aug>`;
const attributes = ['bod', 'agi', 'rea', 'str', 'cha', 'int', 'log', 'wil', 'edg'];

const quality = (n: number, name: string) =>
	`<quality><id>11111111-1111-1111-1111-11111111111${n}</id><name>${name}</name><karma>5</karma><category>Positive</category><source>SR5</source></quality>`;
const lifestyle = (n: number, name: string, cost: number, increment = 'month') =>
	`<lifestyle><id>44444444-4444-4444-4444-44444444444${n}</id><name>${name}</name><cost>${cost}</cost><dice>3</dice><multiplier>60</multiplier><increment>${increment}</increment><source>SR5</source></lifestyle>`;

/** A very small set of rules data. */
export const RULES = {
	'data/books.xml':
		'<chummer><books><book><id>b1</id><name>Core</name><code>SR5</code></book></books></chummer>',
	'data/qualities.xml':
		'<chummer><qualities><quality><id>11111111-1111-1111-1111-111111111111</id><name>Lucky</name><karma>12</karma><category>Positive</category><source>SR5</source></quality>' +
		quality(2, 'Day Job (20 hrs)') +
		quality(3, 'Fame: Local') +
		'</qualities></chummer>',
	'data/drugs.xml':
		'<chummer><drugs><drug><id>77777777-7777-7777-7777-777777777771</id><name>Cram</name><category>Drugs</category><rating>4</rating><threshold>3</threshold><addictiontype>Psychological</addictiontype><cost>10</cost><source>SR5</source></drug></drugs></chummer>',
	'data/gear.xml':
		'<chummer><gears><gear><id>66666666-6666-6666-6666-666666666661</id><name>Medkit</name><category>Biotech</category><rating>6</rating><cost>Rating * 250</cost><source>SR5</source></gear></gears></chummer>',
	'data/skills.xml':
		'<chummer><skills><skill><id>33333333-3333-3333-3333-333333333333</id><name>Pistols</name><attribute>AGI</attribute><category>Combat Active</category><default>True</default></skill></skills></chummer>',
	'data/lifestyles.xml':
		'<chummer><lifestyles><lifestyle><id>44444444-4444-4444-4444-444444444444</id><name>Street</name><cost>0</cost><dice>1</dice><multiplier>20</multiplier><source>SR5</source></lifestyle>' +
		lifestyle(5, 'Low', 2000) +
		lifestyle(6, 'Hospitalized, Basic', 500, 'day') +
		'</lifestyles></chummer>',
	'data/metatypes.xml': `<chummer><metatypes><metatype><id>22222222-2222-2222-2222-222222222222</id><name>Human</name><category>Metahuman</category>${attributes.map(attribute).join('')}<essmax>6</essmax></metatype></metatypes></chummer>`
};

export const zip = (files: Record<string, string>) =>
	zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));

/** A file for a form field. */
export const file = (name: string, content: Uint8Array | string) =>
	new File([typeof content === 'string' ? content : new Uint8Array(content)], name);

/** Upload RULES and make a ruleset of them. Returns its id. */
export async function seedRules(): Promise<string> {
	const { added } = await importPackUpload(db, new PackStorage(dataDir), {
		bytes: zip(RULES),
		fileName: 'data.zip',
		uploadedBy: null
	});
	return (await createRuleset(db, { name: 'Core', basePackId: added[0].id })).id;
}

/** A finished character with a Medkit, as Chummer saves it. */
export const chum5 = (name: string) => `<?xml version="1.0" encoding="utf-8"?>
<character>
  <appversion>5.202.0</appversion>
  <name>${name}</name>
  <metatype>Human</metatype>
  <buildmethod>Karma</buildmethod>
  <created>True</created>
  <attributes>
    <attribute><name>BOD</name><base>1</base><karma>0</karma></attribute>
    <attribute><name>EDG</name><base>1</base><karma>0</karma></attribute>
  </attributes>
  <gears>
    <gear><guid>a0000000-0000-0000-0000-000000000001</guid><sourceid>66666666-6666-6666-6666-666666666661</sourceid><name>Medkit</name><category>Biotech</category><rating>3</rating><qty>1</qty><equipped>True</equipped></gear>
  </gears>
</character>`;

/** Import chum5(name) for a user. Returns the character's id. */
export async function seedCharacter(owner: AppUser, rulesetId: string, name: string) {
	const [out] = await importCharacters(db, new PackStorage(dataDir), {
		owner,
		rulesetId,
		files: [{ name: `${name}.chum5`, bytes: strToU8(chum5(name)) }]
	});
	if (!out?.ok) throw new Error('import failed');
	return out.id;
}
