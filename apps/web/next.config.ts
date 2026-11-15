import type { NextConfig } from 'next';
import path from 'node:path';

const nextConfig: NextConfig = {
	// Monorepo root (where pnpm-lock.yaml lives). Set explicitly because the folder
	// above the monorepo is a Preline UI checkout with its own package-lock.json.
	turbopack: { root: path.resolve(__dirname, '../..') },
};

export default nextConfig;
