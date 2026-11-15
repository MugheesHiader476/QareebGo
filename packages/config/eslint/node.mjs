/** ESLint preset for Node.js code (API, worker, scripts). */
import globals from 'globals';
import base from './base.mjs';

export default [
	...base,
	{
		languageOptions: { globals: { ...globals.node } },
	},
];
