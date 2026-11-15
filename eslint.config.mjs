/**
 * Root ESLint config: lints root files and scripts (e.g. packages/brand/scripts).
 * Packages with their own eslint.config.mjs (apps/web, packages/shared, …) use theirs —
 * lint-staged runs ESLint with config lookup from each file's folder.
 */
import nodeConfig from '@qareebgo/config/eslint/node';

const config = [
	...nodeConfig,
	{
		files: ['**/scripts/**'],
		rules: { 'no-console': 'off' },
	},
];

export default config;
