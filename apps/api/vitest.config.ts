import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// SWC keeps decorator metadata, which NestJS dependency injection needs (esbuild drops it).
export default defineConfig({
	test: {
		globals: true,
		root: './',
		include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
		globalSetup: ['./test/global-setup.ts'],
		setupFiles: ['./test/setup-env.ts'],
		// Integration tests share one test database; run files one at a time.
		fileParallelism: false,
		testTimeout: 20_000,
		hookTimeout: 60_000,
		coverage: {
			provider: 'v8',
			include: ['src/**/*.ts'],
			exclude: ['src/**/*.test.ts', 'src/main.ts', 'src/worker.ts', 'src/generated/**'],
			reporter: ['text-summary'],
		},
	},
	plugins: [swc.vite({ module: { type: 'es6' } })],
});
