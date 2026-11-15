/**
 * Fills apps/api/.env with freshly generated LOCAL secrets (signing keys, encryption keys).
 * Usage: pnpm --filter @qareebgo/api keys:generate
 *
 * Only replaces values that are still "replace-me…" placeholders, so running it twice is safe.
 * Never use these values outside your own computer — production keys live in the secret manager.
 */
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const envPath = fileURLToPath(new URL('../.env', import.meta.url));
const examplePath = fileURLToPath(new URL('../.env.example', import.meta.url));
if (!existsSync(envPath)) writeFileSync(envPath, readFileSync(examplePath, 'utf8'));

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const pem = (value: string) => `"${value.trim().replace(/\n/g, '\\n')}"`;

const generated: Record<string, string> = {
	JWT_PRIVATE_KEY_PEM: pem(privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()),
	JWT_PUBLIC_KEY_PEM: pem(publicKey.export({ type: 'spki', format: 'pem' }).toString()),
	JWT_KEY_ID: `local-${new Date().toISOString().slice(0, 10)}`,
	OTP_HMAC_SECRET: randomBytes(32).toString('base64url'),
	DATA_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
	CNIC_HMAC_SECRET: randomBytes(32).toString('base64url'),
};

let text = readFileSync(envPath, 'utf8');
const changed: string[] = [];
for (const [name, value] of Object.entries(generated)) {
	const line = new RegExp(`^${name}=.*$`, 'm');
	const current = text.match(line)?.[0] ?? '';
	const isPlaceholder = !current || /replace-me|=dev-1$/.test(current);
	if (!isPlaceholder) continue;
	text = current ? text.replace(line, `${name}=${value}`) : `${text.trimEnd()}\n${name}=${value}\n`;
	changed.push(name);
}
writeFileSync(envPath, text);
console.log(
	changed.length ? `Generated: ${changed.join(', ')}` : 'All keys already set — nothing changed.',
);
