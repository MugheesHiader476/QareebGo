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
	{
		// 13 §2: parameterised SQL only (Prisma or tagged $queryRaw); the Unsafe variants are banned.
		files: ['src/**/*.ts'],
		rules: {
			'no-restricted-properties': [
				'error',
				{ property: '$queryRawUnsafe', message: 'Use the tagged $queryRaw (parameterised).' },
				{ property: '$executeRawUnsafe', message: 'Use the tagged $executeRaw (parameterised).' },
			],
		},
	},
	{ files: ['scripts/**', 'prisma/seed.ts'], ...nodeGlobals, rules: { 'no-console': 'off' } },
];

export default config;
