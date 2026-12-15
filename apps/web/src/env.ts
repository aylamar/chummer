// SPDX-License-Identifier: GPL-3.0-or-later
// Every variable here is documented in .env.example and the self-hosting guide.
import { defineEnvVars } from '@sveltejs/kit/env';

const optional = (value: string | undefined) => (value ? value : undefined);

export const variables = defineEnvVars({
	DATABASE_URL: { description: 'Postgres connection string.' },
	ORIGIN: { description: 'Public URL of the app, e.g. `https://chummer.example.com`.' },
	BETTER_AUTH_SECRET: {
		description: 'Secret for signing sessions: 32+ random characters (openssl rand -base64 32).'
	},
	ADMIN_USERNAME: {
		description: 'Creates this admin account on start if no admin exists yet.',
		schema: optional
	},
	ADMIN_PASSWORD: {
		description: 'Password for ADMIN_USERNAME (8+ characters).',
		schema: optional
	},
	DATA_DIR: {
		description:
			'Folder for uploaded data packs. Default `./data` (the Docker image uses `/data`).',
		schema: (value: string | undefined) => value || './data'
	},
	REGISTRATION: {
		description:
			'Who can sign up: `open`, `invite` (admin-issued links) or `closed`. Default `invite`.',
		schema: (value: string | undefined) => {
			const v = (value ?? 'invite').toLowerCase();
			if (v !== 'open' && v !== 'invite' && v !== 'closed')
				throw new Error('REGISTRATION must be open, invite or closed');
			return v;
		}
	}
});
