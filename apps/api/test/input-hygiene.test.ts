/**
 * Bad input is a 400, never a 500 (test plan P5, finding T-07): PostgreSQL text cannot hold a NUL
 * character, so a NUL in a search or in any JSON field must be refused before it reaches the database.
 */
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CategoryIndexService } from '../src/catalog/category-index.service.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { resetDatabase } from './helpers/db.js';
import { BUYER_POINT, setupMarket } from './helpers/market.js';

describe('input hygiene', () => {
	let t: TestApp;
	let m: Awaited<ReturnType<typeof setupMarket>>;
	beforeAll(async () => {
		t = await createTestApp();
		await resetDatabase(t.prisma, t.redis);
		t.app.get(CategoryIndexService).invalidate();
		t.app.get(SettingsService).clearCache();
		m = await setupMarket(t);
	});
	afterAll(async () => t.close());

	it('a NUL character in a search or a body is refused with 400 VALIDATION_FAILED', async () => {
		const at = `lat=${BUYER_POINT.lat}&lng=${BUYER_POINT.lng}`;
		for (const url of [`/v1/products?${at}&q=oil%00`, `/v1/search/suggest?${at}&q=%00`]) {
			const res = await request(t.http).get(url);
			expect({ url, status: res.status, code: res.body.error?.code }).toEqual({
				url,
				status: 400,
				code: 'VALIDATION_FAILED',
			});
		}
		const body = await request(t.http)
			.post('/v1/me/addresses')
			.set(m.buyer.auth)
			.send({ landmarkText: 'Near\u0000Masjid', ...BUYER_POINT });
		expect(body.status).toBe(400);
		expect(body.body.error.code).toBe('VALIDATION_FAILED');
		const message = await request(t.http)
			.post('/v1/auth/login')
			.send({ phone: '03001110002', password: 'pass\u0000word' });
		expect(message.status).toBe(400);
		// Ordinary text with Urdu and symbols still works.
		await request(t.http)
			.get(`/v1/products?${at}&q=${encodeURIComponent('تیل 1L')}`)
			.expect(200);
	});
});
