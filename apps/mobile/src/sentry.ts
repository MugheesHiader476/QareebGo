/**
 * Crash and error reports (Sentry, D-087). On only when EXPO_PUBLIC_SENTRY_DSN is set and not in
 * a development build. Never sends personal data: no IP, no headers, no request bodies, and
 * phone numbers / codes / tokens in messages are masked before anything leaves the phone.
 */
import * as Sentry from '@sentry/react-native';
import { APP_VERSION } from '@/api';

const DSN = process.env.EXPO_PUBLIC_SENTRY_DSN ?? '';

const SECRET = /(\+?92|0)3\d{9}|\b\d{4,6}\b|Bearer\s+[\w.-]+|eyJ[\w-]+\.[\w-]+\.[\w-]+/g;
const scrub = (text?: string) => (text ? text.replace(SECRET, '[x]') : text);

export function initSentry() {
	Sentry.init({
		dsn: DSN,
		enabled: Boolean(DSN) && !__DEV__,
		release: `qareebgo-app@${APP_VERSION}`,
		sendDefaultPii: false,
		tracesSampleRate: 0,
		beforeBreadcrumb: (b) =>
			b.category === 'console' ? null : { ...b, message: scrub(b.message) },
		beforeSend(event) {
			delete event.request;
			delete event.user;
			if (event.message) event.message = scrub(event.message);
			for (const ex of event.exception?.values ?? []) ex.value = scrub(ex.value);
			return event;
		},
	});
}

export const wrapRoot = Sentry.wrap;
