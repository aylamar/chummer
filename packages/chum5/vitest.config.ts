import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		include: ['src/**/*.test.ts'],
		coverage: {
			provider: 'v8',
			include: ['src/**/*.ts'],
			exclude: ['src/**/*.test.ts', 'src/**/test-utils/**'],
			reporter: ['text-summary', 'lcov'],
			thresholds: { lines: 90, branches: 80 }
		}
	}
});
