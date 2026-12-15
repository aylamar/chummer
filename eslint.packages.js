// Shared ESLint config for the pure rules packages in packages/*.
// Engine packages must stay pure: no file, network, database or Svelte imports.
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import ts from 'typescript-eslint';

const forbidden = [
	'fs',
	'node:fs',
	'fs/promises',
	'node:fs/promises',
	'path',
	'node:path',
	'http',
	'node:http',
	'https',
	'node:https',
	'net',
	'node:net',
	'child_process',
	'node:child_process',
	'postgres',
	'drizzle-orm',
	'svelte',
	'@sveltejs/kit'
];

export default ts.config(
	{ ignores: ['coverage/**', 'node_modules/**'] },
	js.configs.recommended,
	...ts.configs.recommended,
	prettier,
	{
		files: ['src/**/*.ts'],
		ignores: ['src/**/*.test.ts', 'src/**/test-utils/**'],
		rules: {
			'no-restricted-imports': [
				'error',
				{
					paths: forbidden.map((name) => ({
						name,
						message: 'Rules packages must stay pure (see CLAUDE.md).'
					})),
					patterns: [
						{
							group: ['svelte/*', '@sveltejs/*', 'drizzle-orm/*'],
							message: 'Rules packages must stay pure.'
						}
					]
				}
			],
			'no-restricted-globals': [
				'error',
				{ name: 'fetch', message: 'Rules packages must stay pure (see CLAUDE.md).' }
			]
		}
	}
);
