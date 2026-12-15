// SPDX-License-Identifier: GPL-3.0-or-later
// Creates (or empties) a dedicated database for end-to-end tests: <db>_e2e next to DATABASE_URL.
// Prints nothing on success. Never touches the main database.
import postgres from 'postgres';

const base =
	process.env.E2E_BASE_DATABASE_URL ?? 'postgres://chummer:chummer@localhost:5432/chummer';
const url = new URL(base);
const dbName = url.pathname.slice(1) + '_e2e';
const admin = postgres(base, { max: 1, onnotice: () => {} });
const exists = await admin`select 1 from pg_database where datname = ${dbName}`;
if (exists.length) {
	await admin.unsafe(
		`select pg_terminate_backend(pid) from pg_stat_activity where datname = '${dbName}' and pid <> pg_backend_pid()`
	);
	await admin.unsafe(`drop database "${dbName}"`);
}
await admin.unsafe(`create database "${dbName}"`);
await admin.end();
