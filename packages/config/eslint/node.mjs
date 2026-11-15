/** ESLint preset for Node.js code (API, worker, scripts). */
import globals from 'globals';
import base from './base.mjs';

/** Node.js globals (process, console, Buffer …) — reusable for script folders in other packages. */
export const nodeGlobals = {
	languageOptions: { globals: { ...globals.node } },
};

const config = [...base, nodeGlobals];

export default config;
