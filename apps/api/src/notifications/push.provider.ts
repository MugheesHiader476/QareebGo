/**
 * Push notifications behind one interface (docs/plan/12 §1): `console` for development/tests,
 * `fcm` (Firebase Cloud Messaging) when the owner adds the Firebase service account.
 */
import { Injectable, Logger } from '@nestjs/common';
import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { InjectEnv } from '../config/config.module.js';
import type { Env } from '../config/env.js';

/** Android notification channels the app creates (docs/plan/10 §5). */
export type PushChannel = 'orders' | 'updates' | 'jobs';
export type PushMessage = {
	title: string;
	body: string;
	channel: PushChannel;
	data: Record<string, string>;
};

export abstract class PushProvider {
	/** Sends to the tokens; returns the tokens FCM says are dead (to delete). */
	abstract send(tokens: string[], message: PushMessage): Promise<{ invalid: string[] }>;
}

@Injectable()
export class ConsolePushProvider extends PushProvider {
	private readonly logger = new Logger('Push');
	readonly sent: { tokens: string[]; message: PushMessage }[] = [];

	async send(tokens: string[], message: PushMessage): Promise<{ invalid: string[] }> {
		this.sent.push({ tokens, message });
		// Never log tokens or the text (it can contain a delivery code).
		this.logger.log(
			{ devices: tokens.length, channel: message.channel, type: message.data.type },
			'Push (console)',
		);
		return { invalid: [] };
	}
}

@Injectable()
export class FcmPushProvider extends PushProvider {
	private readonly app: App;

	constructor(@InjectEnv() env: Env) {
		super();
		const json = JSON.parse(
			Buffer.from(env.FIREBASE_SERVICE_ACCOUNT ?? '', 'base64').toString('utf8'),
		) as Record<string, string>;
		this.app = getApps()[0] ?? initializeApp({ credential: cert(json) });
	}

	async send(tokens: string[], message: PushMessage) {
		if (!tokens.length) return { invalid: [] };
		const result = await getMessaging(this.app).sendEachForMulticast({
			tokens,
			notification: { title: message.title, body: message.body },
			data: message.data,
			android: {
				// New orders and rider job offers must wake the phone and ring (MAX importance channels).
				priority: message.channel === 'orders' || message.channel === 'jobs' ? 'high' : 'normal',
				notification: { channelId: message.channel },
			},
		});
		const invalid = result.responses
			.map((r, i) =>
				!r.success && /registration-token-not-registered|invalid-argument/.test(r.error?.code ?? '')
					? tokens[i]
					: null,
			)
			.filter((t): t is string => Boolean(t));
		return { invalid };
	}
}
