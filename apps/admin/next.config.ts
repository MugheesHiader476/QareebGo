import type { NextConfig } from 'next';
import path from 'node:path';

/** Staff-only panel: never framed by other sites, never indexed by search engines. */
const securityHeaders = [
	{ key: 'X-Frame-Options', value: 'DENY' },
	{
		key: 'Content-Security-Policy',
		value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
	},
	{ key: 'Referrer-Policy', value: 'no-referrer' },
	{ key: 'X-Content-Type-Options', value: 'nosniff' },
	{ key: 'X-Robots-Tag', value: 'noindex, nofollow' },
	{ key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

const nextConfig: NextConfig = {
	// Monorepo root (where pnpm-lock.yaml lives); the parent folder has its own lockfile.
	turbopack: { root: path.resolve(__dirname, '../..') },
	poweredByHeader: false,
	// Production image (task 6.3): a self-contained server in .next/standalone (monorepo-aware).
	output: 'standalone',
	outputFileTracingRoot: path.resolve(__dirname, '../..'),
	async headers() {
		return [{ source: '/:path*', headers: securityHeaders }];
	},
};

export default nextConfig;
