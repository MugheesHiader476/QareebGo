import { nodeGlobals } from '@qareebgo/config/eslint/node';
import nodeConfig from '@qareebgo/config/eslint/node';

const config = [
	...nodeConfig,
	{ ignores: ['src/generated/**', 'dist/**'] },
	{
		rules: {
			// NestJS dependency injection needs real (value) imports of injected classes.
			'@typescript-eslint/consistent-type-imports': 'off',
		},
	},
	{ files: ['scripts/**', 'prisma/seed.ts'], ...nodeGlobals, rules: { 'no-console': 'off' } },
];

export default config;
