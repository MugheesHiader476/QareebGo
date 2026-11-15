import type { NextConfig } from 'next';
import path from 'node:path';

const nextConfig: NextConfig = {
	// Keep this app isolated from the enclosing Preline library checkout.
	turbopack: { root: path.resolve(__dirname) },
};

export default nextConfig;
