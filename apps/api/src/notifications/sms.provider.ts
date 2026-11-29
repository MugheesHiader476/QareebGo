/**
 * SMS sending behind an interface (docs/plan/03 §5, D-088). Chosen by SMS_PROVIDER:
 *   console — development only (prints to the log); refused in production
 *   twilio  — Twilio Messages API
 *   http    — a Pakistani bulk-SMS gateway described by a URL template (SMS_HTTP_URL)
 * Logs never contain the message text, the API key or the full phone number.
 */
import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { maskPhone } from '@qareebgo/shared';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';

const TIMEOUT_MS = 10_000;

export abstract class SmsProvider {
	abstract readonly name: string;
	/** Sends `text` to an E.164 number. Throws on failure. */
	abstract send(toE164: string, text: string): Promise<void>;
}

/**
 * Development only: prints the message to the API log instead of sending it, so you can read
 * the login code. The environment check makes this impossible to use in production.
 */
@Injectable()
export class ConsoleSmsProvider extends SmsProvider {
	readonly name = 'console';
	private readonly logger = new Logger('DevSMS');
	/** Last messages, for automated tests. */
	readonly outbox: { to: string; text: string }[] = [];

	async send(toE164: string, text: string): Promise<void> {
		this.outbox.push({ to: toE164, text });
		if (this.outbox.length > 50) this.outbox.shift();
		this.logger.warn(`[DEV SMS — not really sent] to ${maskPhone(toE164)}: ${text}`);
	}
}

export class SmsSendError extends Error {
	override name = 'SmsSendError';
}

/** +923001234567 → the gateway's number style. */
export function formatPhone(toE164: string, style: 'e164' | '92' | '0'): string {
	if (style === 'e164') return toE164;
	const digits = toE164.replace(/^\+/, '');
	return style === '92' ? digits : `0${digits.slice(2)}`;
}

/** Twilio Messages API (form POST with Basic auth). */
export class TwilioSmsProvider extends SmsProvider {
	readonly name = 'twilio';
	private readonly logger = new Logger('TwilioSMS');

	constructor(
		private readonly env: Env,
		private readonly doFetch: typeof fetch = fetch,
	) {
		super();
	}

	async send(toE164: string, text: string): Promise<void> {
		const sid = this.env.TWILIO_ACCOUNT_SID as string;
		const from = this.env.TWILIO_FROM as string;
		const form = new URLSearchParams({ To: toE164, Body: text });
		form.set(from.startsWith('MG') ? 'MessagingServiceSid' : 'From', from);
		const auth = Buffer.from(`${sid}:${this.env.TWILIO_AUTH_TOKEN as string}`).toString('base64');
		const res = await this.doFetch(
			`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
			{
				method: 'POST',
				headers: {
					Authorization: `Basic ${auth}`,
					'Content-Type': 'application/x-www-form-urlencoded',
				},
				body: form.toString(),
				signal: AbortSignal.timeout(TIMEOUT_MS),
			},
		);
		if (!res.ok) {
			this.logger.error(`SMS to ${maskPhone(toE164)} failed: HTTP ${res.status}`);
			throw new SmsSendError(`Twilio answered ${res.status}`);
		}
	}
}

/** Generic HTTP gateway: fills {to} {text} {key} {sender} (URL-encoded) into SMS_HTTP_URL. */
export class HttpSmsProvider extends SmsProvider {
	readonly name = 'http';
	private readonly logger = new Logger('HttpSMS');

	constructor(
		private readonly env: Env,
		private readonly doFetch: typeof fetch = fetch,
	) {
		super();
	}

	/** The final URL (exported for tests — never log it: it holds the key and the code). */
	buildUrl(toE164: string, text: string): string {
		const values: Record<string, string> = {
			to: formatPhone(toE164, this.env.SMS_HTTP_PHONE_FORMAT),
			text,
			key: this.env.SMS_HTTP_API_KEY ?? '',
			sender: this.env.SMS_HTTP_SENDER ?? '',
		};
		return (this.env.SMS_HTTP_URL as string).replace(/\{(to|text|key|sender)\}/g, (_m, k: string) =>
			encodeURIComponent(values[k] ?? ''),
		);
	}

	async send(toE164: string, text: string): Promise<void> {
		const url = this.buildUrl(toE164, text);
		const post = this.env.SMS_HTTP_METHOD === 'POST';
		const [base, query = ''] = url.split('?');
		const res = await this.doFetch(post ? (base as string) : url, {
			method: this.env.SMS_HTTP_METHOD,
			...(post
				? { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: query }
				: {}),
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
		const answer = await res.text().catch(() => '');
		const match = this.env.SMS_HTTP_OK_MATCH;
		if (!res.ok || (match && !answer.includes(match))) {
			this.logger.error(`SMS to ${maskPhone(toE164)} failed: HTTP ${res.status}`);
			throw new SmsSendError(`SMS gateway answered ${res.status}`);
		}
	}
}

@Global()
@Module({
	providers: [
		ConsoleSmsProvider,
		{
			provide: SmsProvider,
			inject: [ENV, ConsoleSmsProvider],
			useFactory: (env: Env, consoleSms: ConsoleSmsProvider): SmsProvider =>
				env.SMS_PROVIDER === 'twilio'
					? new TwilioSmsProvider(env)
					: env.SMS_PROVIDER === 'http'
						? new HttpSmsProvider(env)
						: consoleSms,
		},
	],
	exports: [SmsProvider, ConsoleSmsProvider],
})
export class SmsModule {}
