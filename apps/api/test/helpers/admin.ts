/** Logs a staff member in through the real API (password → authenticator code). */
import argon2 from 'argon2';
import { generate } from 'otplib';
import request from 'supertest';
import type { TestApp } from './app.js';

const PASSWORD = 'correct-horse-battery-staple';

export async function loginAdmin(
	t: TestApp,
	email: string,
	role: 'SUPER_ADMIN' | 'OPS' | 'FINANCE' | 'CATALOG' | 'SUPPORT' = 'SUPER_ADMIN',
	/** Limit the staff member to these districts (empty = all). */
	districtIds: string[] = [],
) {
	const admin = await t.prisma.adminUser.create({
		data: {
			email,
			fullName: `Test ${role}`,
			adminRole: role,
			districtIds,
			passwordHash: await argon2.hash(PASSWORD, { type: argon2.argon2id }),
		},
	});
	const step1 = await request(t.http)
		.post('/v1/admin/auth/login')
		.send({ email, password: PASSWORD })
		.expect(200);
	const code = await generate({ secret: step1.body.manualKey as string });
	const step2 = await request(t.http)
		.post('/v1/admin/auth/totp')
		.send({ challengeToken: step1.body.challengeToken, code })
		.expect(200);
	return {
		adminId: admin.id,
		auth: { Authorization: `Bearer ${step2.body.accessToken as string}` },
	};
}
