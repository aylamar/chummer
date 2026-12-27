import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter(),
			// The other security headers are in src/lib/server/security-headers.ts.
			csp: {
				directives: {
					'default-src': ['self'],
					'script-src': ['self'],
					// Components set inline styles for sizes and popup positions.
					'style-src': ['self', 'unsafe-inline'],
					'img-src': ['self', 'data:', 'blob:'],
					'object-src': ['none'],
					'base-uri': ['self'],
					'form-action': ['self'],
					'frame-ancestors': ['none']
				}
			}
		})
	],
	test: {
		expect: { requireAssertions: true },
		// Password hashing is slow on purpose, so tests that sign in many times take several seconds on
		// a busy CI runner.
		testTimeout: 60_000,
		coverage: {
			provider: 'v8',
			// Components (.svelte) are covered by the end-to-end tests, which this does not count.
			include: ['src/**/*.ts'],
			exclude: ['src/**/*.{test,e2e}.ts', 'src/**/*.d.ts', 'src/lib/server/**/test-*.ts'],
			reporter: ['text-summary', 'lcov'],
			thresholds: { lines: 90, branches: 80 }
		},
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
