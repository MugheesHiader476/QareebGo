import { describe, expect, it } from 'vitest';
import { adminLoginBody, adminLoginResponse, auditLogQuery } from './admin';
import {
	loginBody,
	passwordSchema,
	registerBody,
	resetCodeSchema,
	resetPasswordBody,
	updateDeviceBody,
	updateMeBody,
} from './auth';
import { MAX_UPLOAD_BYTES, uploadUrlBody } from './files';
import { createAddressBody, geoResolveQuery, updateAddressBody } from './geo';

describe('login contracts', () => {
	it('normalises every Pakistani way of writing a mobile number to +92; others are refused', () => {
		for (const phone of [
			'0300-1234567',
			'0300 123 4567',
			'+92 300 1234567',
			'923001234567',
			'00923001234567',
			'3001234567',
			'۰۳۰۰۱۲۳۴۵۶۷', // Urdu digits
		])
			expect(loginBody.parse({ phone, password: 'x' }).phone, phone).toBe('+923001234567');
		for (const phone of ['12345', '0400 1234567', '+44 7700 900123', '0300 12345678', 'abc', ''])
			expect(loginBody.safeParse({ phone, password: 'x' }).success, phone).toBe(false);
	});

	it('sign-up: strict body, a real account type and a not-too-easy password; device defaults to android', () => {
		const ok = registerBody.parse({
			phone: '03001234567',
			password: 'green-tea-2026',
			accountType: 'RIDER',
		});
		expect(ok.device).toEqual({ platform: 'android' });
		expect(
			registerBody.safeParse({ phone: '03001234567', password: 'green-tea-2026' }).success,
		).toBe(false);
		expect(
			registerBody.safeParse({
				phone: '03001234567',
				password: 'green-tea-2026',
				accountType: 'ADMIN',
			}).success,
		).toBe(false);
		expect(
			registerBody.safeParse({
				phone: '03001234567',
				password: 'green-tea-2026',
				accountType: 'BUYER',
				x: 1,
			}).success,
		).toBe(false);
		for (const weak of [
			'short1',
			'12345678',
			'PASSWORD',
			'Pakistan1',
			'aaaaaaaa',
			'ababababab',
			'x'.repeat(129),
		])
			expect(passwordSchema.safeParse(weak).success, weak).toBe(false);
		for (const good of ['green-tea-2026', 'meri dukan 786', 'ﺟﮭﻨﮓ-بازار-1'])
			expect(passwordSchema.safeParse(good).success, good).toBe(true);
	});

	it('recovery and reset codes ignore case, spaces and dashes', () => {
		expect(resetCodeSchema.parse('abcd-efgh 2345-6723')).toBe('ABCDEFGH23456723');
		for (const bad of ['ABC', 'ABCD-EFGH-1890-0000', 'ABCD!EFGH23', 'A'.repeat(21)])
			expect(resetCodeSchema.safeParse(bad).success, bad).toBe(false);
		expect(
			resetPasswordBody.parse({
				phone: '03001234567',
				code: 'abcd efgh jk',
				newPassword: 'green-tea-2026',
			}).code,
		).toBe('ABCDEFGHJK');
	});

	it('profile updates: trimmed names, no markup characters, something to update', () => {
		expect(updateMeBody.parse({ fullName: '  Ahmed Ali  ' })).toEqual({ fullName: 'Ahmed Ali' });
		expect(updateMeBody.safeParse({ fullName: '<script>' }).success).toBe(false);
		expect(updateMeBody.safeParse({ fullName: 'A' }).success).toBe(false);
		expect(updateMeBody.safeParse({}).success).toBe(false);
		expect(updateMeBody.parse({ preferredLang: 'en' })).toEqual({ preferredLang: 'en' });
		expect(updateDeviceBody.safeParse({ platform: 'android' }).success).toBe(false); // platform cannot change
	});
});

describe('staff contracts', () => {
	it('email is trimmed and lower-cased', () => {
		expect(adminLoginBody.parse({ email: ' Boss@QareebGo.PK ', password: 'x' }).email).toBe(
			'boss@qareebgo.pk',
		);
		expect(adminLoginBody.safeParse({ email: 'not-an-email', password: 'x' }).success).toBe(false);
	});

	it('the login reply is either "code required" or "set up the authenticator"', () => {
		expect(adminLoginResponse.parse({ step: 'TOTP_REQUIRED', challengeToken: 't' }).step).toBe(
			'TOTP_REQUIRED',
		);
		expect(
			adminLoginResponse.safeParse({
				step: 'TOTP_SETUP',
				challengeToken: 't',
				otpauthUrl: 'https://evil',
				manualKey: 'K',
			}).success,
		).toBe(false);
	});

	it('audit log query has sensible defaults and limits', () => {
		expect(auditLogQuery.parse({})).toEqual({ limit: 50 });
		expect(auditLogQuery.safeParse({ limit: '500' }).success).toBe(false);
	});
});

describe('upload contracts', () => {
	it('enforces the per-purpose size limit and photo types', () => {
		expect(
			uploadUrlBody.safeParse({
				purpose: 'KYC',
				mime: 'image/jpeg',
				sizeBytes: MAX_UPLOAD_BYTES.KYC,
			}).success,
		).toBe(true);
		const big = uploadUrlBody.safeParse({
			purpose: 'PRODUCT_IMAGE',
			mime: 'image/jpeg',
			sizeBytes: MAX_UPLOAD_BYTES.PRODUCT_IMAGE + 1,
		});
		expect(big.success).toBe(false);
		expect(big.error?.issues[0]?.path).toEqual(['sizeBytes']);
		expect(
			uploadUrlBody.safeParse({ purpose: 'KYC', mime: 'image/gif', sizeBytes: 10 }).success,
		).toBe(false);
	});
});

describe('address contracts', () => {
	it('a landmark is required; contact phone is normalised; label defaults to HOME', () => {
		const ok = createAddressBody.parse({
			landmarkText: ' Near mosque ',
			lat: 31.5,
			lng: 74.3,
			contactPhone: '03011234567',
		});
		expect(ok).toMatchObject({
			label: 'HOME',
			landmarkText: 'Near mosque',
			contactPhone: '+923011234567',
		});
		expect(createAddressBody.safeParse({ landmarkText: 'ab', lat: 31.5, lng: 74.3 }).success).toBe(
			false,
		);
		expect(
			createAddressBody.safeParse({ landmarkText: 'Near mosque', lat: 95, lng: 74.3 }).success,
		).toBe(false);
	});

	it('edits must move lat and lng together and change something', () => {
		expect(updateAddressBody.safeParse({ lat: 31.5 }).success).toBe(false);
		expect(updateAddressBody.safeParse({}).success).toBe(false);
		expect(updateAddressBody.parse({ lat: 31.5, lng: 74.3 })).toEqual({ lat: 31.5, lng: 74.3 });
		expect(updateAddressBody.parse({ isDefault: true })).toEqual({ isDefault: true });
		expect(updateAddressBody.safeParse({ isDefault: false }).success).toBe(false);
	});

	it('resolve query accepts numbers from the URL', () => {
		expect(geoResolveQuery.parse({ lat: '31.52', lng: '74.35' })).toEqual({
			lat: 31.52,
			lng: 74.35,
		});
	});
});
