/**
 * Commit messages follow Conventional Commits, e.g.
 *   feat(api): add OTP login
 *   fix(mobile): basket total rounding
 *   docs: update roadmap
 */
const config = {
	extends: ['@commitlint/config-conventional'],
	rules: {
		'scope-enum': [
			2,
			'always',
			[
				'api',
				'mobile',
				'admin',
				'web',
				'shared',
				'config',
				'brand',
				'design-tokens',
				'api-client',
				'category-seed',
				'infra',
				'ci',
				'plan',
				'deps',
				'release',
			],
		],
		'body-max-line-length': [1, 'always', 100],
	},
};

export default config;
