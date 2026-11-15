import nextConfig from '@qareebgo/config/eslint/next';

const config = [
	...nextConfig,
	// Lets Next's rules find this app when ESLint runs from the monorepo root (lint-staged).
	{ settings: { next: { rootDir: import.meta.dirname } } },
];

export default config;
