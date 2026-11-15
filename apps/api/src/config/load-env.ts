import { existsSync } from 'node:fs';

/** Development convenience: read apps/api/.env if present. Production passes real env variables. */
export function loadLocalEnv(path = '.env'): void {
	if (process.env.NODE_ENV === 'production' || !existsSync(path)) return;
	process.loadEnvFile(path);
}

/** PEM keys are stored on one line in .env with "\\n" escapes. */
export const unescapePem = (value: string): string => value.replace(/\\n/g, '\n');
