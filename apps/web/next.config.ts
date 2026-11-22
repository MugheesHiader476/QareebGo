import type { NextConfig } from 'next';
import path from 'node:path';

// Static legal pages only: no scripts from other sites, no frames, no forms.
const SECURITY_HEADERS = [
	{
		key: 'Content-Security-Policy',
		value:
			"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'none'; object-src 'none'",
	},
	{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
	{ key: 'X-Content-Type-Options', value: 'nosniff' },
	{ key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
	{ key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

const nextConfig: NextConfig = {
	output: 'standalone',
	outputFileTracingRoot: path.resolve(__dirname, '../..'),
	poweredByHeader: false,
	// Monorepo root (where pnpm-lock.yaml lives). The folder above the monorepo has its own lockfile.
	turbopack: { root: path.resolve(__dirname, '../..') },
	headers: async () => [{ source: '/:path*', headers: SECURITY_HEADERS }],
};

export default nextConfig;
