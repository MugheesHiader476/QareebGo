/**
 * Environment configuration, validated once at startup. The process refuses to boot with
 * missing, malformed or unsafe values (docs/plan/13-security.md: "boot fails on missing or
 * default secrets in prod"). Every variable is documented in apps/api/.env.example.
 */
import { z } from 'zod';

const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

const csv = z
	.string()
	.default('')
	.transform((v) =>
		v
			.split(',')
			.map((s) => s.trim())
			.filter(Boolean),
	);

const PLACEHOLDER = /replace-me/i;

const envSchema = z
	.object({
		NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
		PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
		HOST: z.string().default('0.0.0.0'),
		APP_BASE_URL: z.url().default('http://127.0.0.1:4000'),
		LOG_LEVEL: z
			.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
			.default('info'),
		LOG_PRETTY: bool.default(false),
		CORS_ORIGINS: csv,
		API_DOCS_ENABLED: bool.optional(),
		/**
		 * How many proxies sit in front of the API (Cloudflare + load balancer = 2). The client IP
		 * (used for rate limits) is read that many hops back in X-Forwarded-For. 0 = use the
		 * connection's own address and ignore the header, so clients cannot fake their IP.
		 * Required in production; read it with trustProxyHops(env).
		 */
		TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).optional(),

		DATABASE_URL: z.string().startsWith('postgresql://'),
		// rediss:// = TLS (managed Redis in production); redisOptionsFromUrl turns it into ioredis tls.
		REDIS_URL: z.string().regex(/^rediss?:\/\//, 'must start with redis:// or rediss://'),

		S3_ENDPOINT: z.url(),
		S3_REGION: z.string().default('us-east-1'),
		S3_ACCESS_KEY: z.string().min(1),
		S3_SECRET_KEY: z.string().min(1),
		S3_PUBLIC_BUCKET: z.string().min(1),
		S3_PRIVATE_BUCKET: z.string().min(1),
		S3_FORCE_PATH_STYLE: bool.default(true),
		/** Endpoint the PHONE uses for presigned uploads (LAN IP in dev; defaults to S3_ENDPOINT). */
		S3_PUBLIC_ENDPOINT: z.url().optional(),
		PUBLIC_ASSET_BASE_URL: z.url(),

		JWT_PRIVATE_KEY_PEM: z.string().min(1),
		JWT_PUBLIC_KEY_PEM: z.string().min(1),
		JWT_KEY_ID: z.string().min(1),
		ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
		REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
		ADMIN_ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
		ADMIN_IDLE_TIMEOUT_MINUTES: z.coerce.number().int().min(5).max(240).default(30),
		ADMIN_ABSOLUTE_TIMEOUT_HOURS: z.coerce.number().int().min(1).max(24).default(12),
		/** HMAC key for one-time recovery and staff reset codes (name kept from the SMS-OTP era). */
		OTP_HMAC_SECRET: z.string().min(32),
		/**
		 * Phone ownership verification (D-089). Launch phase: 'off' only — no provider exists. A future
		 * provider adds its value here and binds an adapter in auth/phone-verification.ts.
		 */
		PHONE_VERIFICATION: z.enum(['off']).default('off'),
		/** DEV ONLY (scripts/test-accounts.ts): never set in production — boot fails if it is. */
		TEST_ACCOUNTS_PASSWORD: z.string().optional(),
		/** DEV ONLY: any map point counts as inside the launch district (test from anywhere). */
		DEV_ANY_LOCATION: bool.default(false),

		DATA_ENCRYPTION_KEY: z.string().min(1),
		CNIC_HMAC_SECRET: z.string().min(32),

		/**
		 * Login-code SMS (D-088): console (dev log only), twilio, or http — a generic Pakistani
		 * bulk-SMS gateway described by a URL template.
		 */
		SMS_PROVIDER: z.enum(['console', 'twilio', 'http']).default('console'),
		TWILIO_ACCOUNT_SID: z.string().optional(),
		TWILIO_AUTH_TOKEN: z.string().optional(),
		/** A sender number (+1…) or a Messaging Service SID (MG…). */
		TWILIO_FROM: z.string().optional(),
		/**
		 * https URL with placeholders {to} {text} and optionally {key} {sender}, e.g.
		 * https://api.example.pk/send?api_key={key}&mask={sender}&to={to}&msg={text}
		 */
		SMS_HTTP_URL: z.string().optional(),
		SMS_HTTP_METHOD: z.enum(['GET', 'POST']).default('GET'),
		SMS_HTTP_API_KEY: z.string().optional(),
		SMS_HTTP_SENDER: z.string().optional(),
		/** How {to} is written: +923001234567 (e164), 923001234567 (92) or 03001234567 (0). */
		SMS_HTTP_PHONE_FORMAT: z.enum(['e164', '92', '0']).default('92'),
		/** Optional text the gateway's answer must contain to count as sent (many answer 200 on errors). */
		SMS_HTTP_OK_MATCH: z.string().optional(),
		SMS_DAILY_BUDGET: z.coerce.number().int().min(0).default(2000),
		/** Push notifications: console (log only) or fcm (Firebase Cloud Messaging). */
		PUSH_PROVIDER: z.enum(['console', 'fcm']).default('console'),
		/** Firebase service-account JSON, base64-encoded (only for PUSH_PROVIDER=fcm). Never commit it. */
		FIREBASE_SERVICE_ACCOUNT: z.string().optional(),
		MAIL_PROVIDER: z.enum(['smtp', 'console']).default('console'),
		SMTP_URL: z.string().optional(),
		/** Category-suggestion AI fallback (docs/plan/07 §2.3). `none` = deterministic steps only. */
		LLM_PROVIDER: z.enum(['none', 'anthropic']).default('none'),
		/** Smallest/cheapest current Claude model, per the plan; change only with an owner decision. */
		LLM_MODEL: z.string().min(1).default('claude-haiku-5-5'),
		ANTHROPIC_API_KEY: z.string().optional(),

		SEED_SUPER_ADMIN_EMAIL: z.email().optional(),
		SEED_SUPER_ADMIN_PASSWORD: z.string().optional(),

		SENTRY_DSN: z.string().optional(),
	})
	.superRefine((env, ctx) => {
		if (env.PUSH_PROVIDER === 'fcm' && !env.FIREBASE_SERVICE_ACCOUNT) {
			ctx.addIssue({
				code: 'custom',
				path: ['FIREBASE_SERVICE_ACCOUNT'],
				message: 'is required when PUSH_PROVIDER=fcm (base64 of the Firebase service-account JSON)',
			});
		}
		if (env.LLM_PROVIDER === 'anthropic' && !env.ANTHROPIC_API_KEY) {
			ctx.addIssue({
				code: 'custom',
				path: ['ANTHROPIC_API_KEY'],
				message: 'is required when LLM_PROVIDER=anthropic',
			});
		}
		const key = Buffer.from(env.DATA_ENCRYPTION_KEY, 'base64');
		if (key.length !== 32) {
			ctx.addIssue({
				code: 'custom',
				path: ['DATA_ENCRYPTION_KEY'],
				message:
					'must be 32 random bytes, base64-encoded (run: pnpm --filter @qareebgo/api keys:generate)',
			});
		}
		if (
			env.SMS_PROVIDER === 'twilio' &&
			!(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM)
		) {
			ctx.addIssue({
				code: 'custom',
				path: ['TWILIO_ACCOUNT_SID'],
				message:
					'TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM are required for SMS_PROVIDER=twilio',
			});
		}
		if (env.SMS_PROVIDER === 'http') {
			const url = env.SMS_HTTP_URL ?? '';
			if (!url.startsWith('https://') || !url.includes('{to}') || !url.includes('{text}'))
				ctx.addIssue({
					code: 'custom',
					path: ['SMS_HTTP_URL'],
					message: 'must be an https:// URL containing {to} and {text} for SMS_PROVIDER=http',
				});
			if (url.includes('{key}') && !env.SMS_HTTP_API_KEY)
				ctx.addIssue({
					code: 'custom',
					path: ['SMS_HTTP_API_KEY'],
					message: 'is required by {key}',
				});
		}
		if (env.NODE_ENV !== 'production') return;
		// Production safety: no dev shortcuts, no placeholders.
		if (env.DEV_ANY_LOCATION) {
			ctx.addIssue({
				code: 'custom',
				path: ['DEV_ANY_LOCATION'],
				message: 'must not be set in production',
			});
		}
		if (env.TEST_ACCOUNTS_PASSWORD) {
			ctx.addIssue({
				code: 'custom',
				path: ['TEST_ACCOUNTS_PASSWORD'],
				message: 'is for development test accounts only and must not be set in production',
			});
		}
		for (const name of [
			'JWT_PRIVATE_KEY_PEM',
			'OTP_HMAC_SECRET',
			'DATA_ENCRYPTION_KEY',
			'CNIC_HMAC_SECRET',
			'S3_SECRET_KEY',
		] as const) {
			if (PLACEHOLDER.test(env[name]) || env[name].includes('dev')) {
				ctx.addIssue({ code: 'custom', path: [name], message: 'looks like a development value' });
			}
		}
		if (env.TRUST_PROXY_HOPS === undefined) {
			ctx.addIssue({
				code: 'custom',
				path: ['TRUST_PROXY_HOPS'],
				message:
					'must be set in production to the number of proxies in front of the API (e.g. 2 for Cloudflare + load balancer)',
			});
		}
		if (env.SMS_PROVIDER === 'console') {
			ctx.addIssue({
				code: 'custom',
				path: ['SMS_PROVIDER'],
				message: 'console SMS cannot be used in production',
			});
		}
	});

export type Env = z.infer<typeof envSchema>;

export class EnvError extends Error {
	override name = 'EnvError';
}

/** Parses and validates; the message lists every bad variable (names only — never values). */
export function parseEnv(source: Record<string, string | undefined> = process.env): Env {
	const result = envSchema.safeParse(source);
	if (!result.success) {
		const lines = result.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
		throw new EnvError(`Invalid environment configuration:\n${lines.join('\n')}`);
	}
	return result.data;
}

/** Number of trusted proxy hops; 0 (no proxy) when not set outside production. */
export const trustProxyHops = (env: Env) => env.TRUST_PROXY_HOPS ?? 0;

const LOOPBACK = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/;

/**
 * Development warnings that do not stop the API but explain a broken phone feature:
 * a loopback storage address means a phone cannot upload or show photos (on the phone,
 * 127.0.0.1 is the phone itself).
 */
export function phoneReachabilityWarnings(env: Env): string[] {
	if (env.NODE_ENV !== 'development') return [];
	const warnings: string[] = [];
	const upload = new URL(env.S3_PUBLIC_ENDPOINT ?? env.S3_ENDPOINT);
	if (LOOPBACK.test(upload.hostname)) {
		warnings.push(
			'S3_PUBLIC_ENDPOINT points at this computer only, so phones cannot upload photos. Set it to your Wi-Fi IP (hostname -I), e.g. http://192.168.1.10:9000',
		);
	}
	if (LOOPBACK.test(new URL(env.PUBLIC_ASSET_BASE_URL).hostname)) {
		warnings.push(
			'PUBLIC_ASSET_BASE_URL points at this computer only, so phones cannot show product photos. Use your Wi-Fi IP.',
		);
	}
	return warnings;
}

/** Docs page on unless production (or explicitly set). */
export const apiDocsEnabled = (env: Env) => env.API_DOCS_ENABLED ?? env.NODE_ENV !== 'production';
