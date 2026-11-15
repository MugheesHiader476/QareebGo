/**
 * ESLint preset for Next.js apps (staff admin panel, legal pages site).
 * Uses Next's own configs (which already include typescript-eslint) plus QareebGo rules.
 */
import prettier from 'eslint-config-prettier/flat';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';
import { ignores, sharedRules } from './base.mjs';

export default [
	ignores,
	{ ignores: ['next-env.d.ts'] },
	...nextVitals,
	...nextTypescript,
	sharedRules,
	prettier,
];
