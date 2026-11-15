import { defineConfig } from 'tsup';

// Builds ESM (apps, Next.js) and CommonJS (NestJS API) with type declarations.
export default defineConfig({
	entry: ['src/index.ts'],
	format: ['esm', 'cjs'],
	dts: true,
	sourcemap: true,
	clean: true,
	target: 'es2022',
});
