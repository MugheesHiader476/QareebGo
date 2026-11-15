/**
 * Base ESLint preset for every TypeScript package (libraries, API, tooling).
 * Formatting is Prettier's job, so stylistic rules are switched off at the end.
 */
import js from '@eslint/js';
import prettier from 'eslint-config-prettier/flat';
import tseslint from 'typescript-eslint';

export const ignores = {
	ignores: ['**/dist/**', '**/coverage/**', '**/.turbo/**', '**/node_modules/**', '**/.next/**'],
};

export const sharedRules = {
	rules: {
		'no-console': ['warn', { allow: ['warn', 'error'] }],
		eqeqeq: ['error', 'always', { null: 'ignore' }],
		'prefer-const': 'error',
		'@typescript-eslint/no-unused-vars': [
			'error',
			{ argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
		],
		'@typescript-eslint/consistent-type-imports': 'error',
		'@typescript-eslint/no-explicit-any': 'error',
	},
};

export default tseslint.config(
	ignores,
	js.configs.recommended,
	...tseslint.configs.recommended,
	sharedRules,
	prettier,
);
