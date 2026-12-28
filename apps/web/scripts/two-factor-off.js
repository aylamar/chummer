// SPDX-License-Identifier: GPL-3.0-or-later
// Turns off two-factor login for one account and logs it out everywhere: the way back in for an
// admin who lost their phone and backup codes when no other admin can help. Does the same as
// removeTwoFactor in src/lib/server/two-factor.ts. Run it where the app runs:
//   docker compose exec app node scripts/two-factor-off.js <username>
import postgres from 'postgres';

const url = process.env.DATABASE_URL;
const username = process.argv[2]?.toLowerCase();
if (!url || !username) {
	console.error(
		url ? 'Usage: node scripts/two-factor-off.js <username>' : 'DATABASE_URL is not set'
	);
	process.exit(1);
}
const client = postgres(url, { max: 1, onnotice: () => {} });
const found = await client.begin(async (sql) => {
	/** @type {{ id: string }[]} */
	const [user] = await sql`
		update "user" set two_factor_enabled = false where username = ${username} returning id`;
	if (!user) return false;
	await sql`delete from two_factor where user_id = ${user.id}`;
	await sql`delete from session where user_id = ${user.id}`;
	await sql`
		insert into audit_log (action, target_type, target_id)
		values ('server.user.two-factor.off', 'user', ${user.id})`;
	return true;
});
await client.end();
if (!found) {
	console.error(`No account is named ${username}`);
	process.exit(1);
}
console.log(`Two-factor login is off for ${username}`);
