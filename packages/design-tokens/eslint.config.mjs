import baseConfig from '@qareebgo/config/eslint/base';
import { nodeGlobals } from '@qareebgo/config/eslint/node';

const config = [
	...baseConfig,
	{ files: ['scripts/**'], ...nodeGlobals, rules: { 'no-console': 'off' } },
];

export default config;
