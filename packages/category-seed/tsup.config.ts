import { defineConfig } from 'tsup';

// The JSON data is bundled into the build, so the API and admin get it without file paths.
export default defineConfig({
	entry: ['src/index.ts'],
	format: ['esm', 'cjs'],
	dts: true,
	sourcemap: true,
	clean: true,
	target: 'es2022',
});
