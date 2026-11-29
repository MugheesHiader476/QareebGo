import { describe, expect, it, vi } from 'vitest';
import type { Env } from '../config/env.js';
import { formatPhone, HttpSmsProvider, SmsSendError, TwilioSmsProvider } from './sms.provider.js';

const env = (over: Partial<Env>) =>
	({ SMS_HTTP_METHOD: 'GET', SMS_HTTP_PHONE_FORMAT: '92', ...over }) as Env;

describe('SMS providers (D-088)', () => {
	it('writes the number the way the gateway wants it', () => {
		expect(formatPhone('+923001234567', 'e164')).toBe('+923001234567');
		expect(formatPhone('+923001234567', '92')).toBe('923001234567');
		expect(formatPhone('+923001234567', '0')).toBe('03001234567');
	});

	it('http gateway: fills and URL-encodes the template; GET by default', async () => {
		const fetchMock = vi.fn(async () => new Response('OK: queued', { status: 200 }));
		const sms = new HttpSmsProvider(
			env({
				SMS_HTTP_URL: 'https://gw.example.pk/send?key={key}&mask={sender}&to={to}&msg={text}',
				SMS_HTTP_API_KEY: 'k&1',
				SMS_HTTP_SENDER: 'QareebGo',
				SMS_HTTP_OK_MATCH: 'OK',
			}),
			fetchMock as unknown as typeof fetch,
		);
		await sms.send('+923001234567', 'Code: 123456 & more');
		const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe(
			'https://gw.example.pk/send?key=k%261&mask=QareebGo&to=923001234567&msg=Code%3A%20123456%20%26%20more',
		);
		expect(init.method).toBe('GET');
	});

	it('http gateway: POST sends the query as a form; an answer without the OK text fails', async () => {
		const fetchMock = vi.fn(async () => new Response('ERROR: low balance', { status: 200 }));
		const sms = new HttpSmsProvider(
			env({
				SMS_HTTP_URL: 'https://gw.example.pk/api?to={to}&text={text}',
				SMS_HTTP_METHOD: 'POST',
				SMS_HTTP_OK_MATCH: 'OK',
			}),
			fetchMock as unknown as typeof fetch,
		);
		await expect(sms.send('+923001234567', 'hi')).rejects.toBeInstanceOf(SmsSendError);
		const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('https://gw.example.pk/api');
		expect(init.body).toBe('to=923001234567&text=hi');
	});

	it('twilio: form POST with basic auth; a messaging service id is sent as such', async () => {
		const fetchMock = vi.fn(async () => new Response('{}', { status: 201 }));
		const sms = new TwilioSmsProvider(
			env({ TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 'secret', TWILIO_FROM: 'MG9' }),
			fetchMock as unknown as typeof fetch,
		);
		await sms.send('+923001234567', 'Code 123456');
		const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('https://api.twilio.com/2010-04-01/Accounts/AC1/Messages.json');
		expect((init.headers as Record<string, string>).Authorization).toBe(
			`Basic ${Buffer.from('AC1:secret').toString('base64')}`,
		);
		expect(String(init.body)).toBe('To=%2B923001234567&Body=Code+123456&MessagingServiceSid=MG9');
		fetchMock.mockResolvedValueOnce(new Response('{}', { status: 401 }));
		await expect(sms.send('+923001234567', 'x')).rejects.toBeInstanceOf(SmsSendError);
	});
});
