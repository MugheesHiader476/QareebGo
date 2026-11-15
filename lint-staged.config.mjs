/**
 * Runs on `git commit` for staged files only (keeps commits fast).
 * ESLint looks up the nearest eslint.config.* for each file, so every package keeps its own preset.
 */
const config = {
	'*.{ts,tsx,js,mjs,cjs}': [
		'prettier --write',
		'eslint --flag v10_config_lookup_from_file --fix --max-warnings=0 --no-warn-ignored',
	],
	'*.{json,md,css,yml,yaml}': 'prettier --write',
};

export default config;
