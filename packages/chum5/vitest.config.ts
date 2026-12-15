import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		include: ['src/**/*.test.ts'],
		// Tests that compile all of Chummer's data take several seconds on a busy CI runner.
		testTimeout: 60_000,
		coverage: {
			provider: 'v8',
			include: ['src/**/*.ts'],
			exclude: ['src/**/*.test.ts', 'src/**/test-utils/**'],
			reporter: ['text-summary', 'lcov'],
			thresholds: { lines: 90, branches: 80 }
		}
	}
});
