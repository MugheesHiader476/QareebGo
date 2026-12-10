import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { type Env, parseEnv, phoneReachabilityWarnings } from '../config/env.js';
import { StorageService } from './storage.service.js';

const env = (overrides: Record<string, string> = {}): Env =>
	parseEnv({
		DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
		REDIS_URL: 'redis://localhost:6379',
		S3_ENDPOINT: 'http://127.0.0.1:9000',
		S3_PUBLIC_ENDPOINT: 'http://192.168.18.17:9000',
		S3_ACCESS_KEY: 'k',
		S3_SECRET_KEY: 's',
		S3_PUBLIC_BUCKET: 'pub',
		S3_PRIVATE_BUCKET: 'priv',
		PUBLIC_ASSET_BASE_URL: 'http://192.168.18.17:9000/pub',
		JWT_PRIVATE_KEY_PEM: 'private',
		JWT_PUBLIC_KEY_PEM: 'public',
		JWT_KEY_ID: 'k1',
		OTP_HMAC_SECRET: 'x'.repeat(40),
		DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
		CNIC_HMAC_SECRET: 'y'.repeat(40),
		...overrides,
	});

describe('file storage links for phones', () => {
	it('upload and download links are signed for the address the phone calls, not the internal one', async () => {
		const storage = new StorageService(env());
		const put = new URL(await storage.presignPut('private', 'kyc/a.jpg', 'image/jpeg', 1234));
		const get = new URL(await storage.presignGet('kyc/a.jpg'));
		for (const link of [put, get]) {
			expect(link.host).toBe('192.168.18.17:9000');
			expect(link.searchParams.get('X-Amz-SignedHeaders')).toContain('host');
		}
		expect(storage.publicUrl('p/1.webp')).toBe('http://192.168.18.17:9000/pub/p/1.webp');
		// SEC-F02: the upload size and type are part of the signature, not just the host.
		const signed = put.searchParams.get('X-Amz-SignedHeaders')?.split(';') ?? [];
		expect(signed).toEqual(expect.arrayContaining(['content-length', 'content-type', 'host']));
	});

	it('the development storage port is reachable from a phone on the Wi-Fi (not this computer only)', () => {
		const compose = readFileSync(
			fileURLToPath(new URL('../../../../infra/docker/docker-compose.dev.yml', import.meta.url)),
			'utf8',
		);
		const storageBlock = compose.slice(
			compose.indexOf('\n  storage:'),
			compose.indexOf('\n  storage-init:'),
		);
		const apiPort = storageBlock.match(/- '(.+):9000'/)?.[1];
		expect(apiPort).toBeDefined();
		expect(apiPort).not.toMatch(/^127\.0\.0\.1:/);
		expect(apiPort).toMatch(/^\$\{S3_BIND:-0\.0\.0\.0\}:/);
	});

	it('warns at startup when phones could not reach file storage', () => {
		expect(phoneReachabilityWarnings(env())).toEqual([]);
		const local = env({
			S3_PUBLIC_ENDPOINT: 'http://127.0.0.1:9000',
			PUBLIC_ASSET_BASE_URL: 'http://localhost:9000/pub',
		});
		const warnings = phoneReachabilityWarnings(local);
		expect(warnings).toHaveLength(2);
		expect(warnings[0]).toMatch(/S3_PUBLIC_ENDPOINT/);
		expect(warnings[1]).toMatch(/PUBLIC_ASSET_BASE_URL/);
		// Tests and production never warn about this.
		expect(phoneReachabilityWarnings({ ...local, NODE_ENV: 'test' })).toEqual([]);
	});
});
