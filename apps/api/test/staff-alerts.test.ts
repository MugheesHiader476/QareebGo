/**
 * Staff alerts by email and in the panel bell (audit API-003, D-117 replacing D-109):
 *  - a silent shop is stuck from the reminder (2 min), before the 5-minute auto-cancel;
 *  - missed ack, stuck, no rider found twice and a failed money check raise lasting alerts;
 *  - each alert is emailed once (to the addresses in `alerts.email`), at most `maxPerHour` per hour;
 *  - emails go to Mailpit only, and carry no names, phones or addresses — order number + link only;
 *  - the bell and resolve are district-scoped and permission-checked.
 * Emails are read back from Mailpit's API, filtered by a recipient unique to this run (the mailbox is
 * shared with development and is never wiped here).
 */
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { StaffAlertsService } from '../src/alerts/staff-alerts.service.js';
import { CategoryIndexService } from '../src/catalog/category-index.service.js';
import { parseEnv, EnvError } from '../src/config/env.js';
import { TimersService } from '../src/events/timers.service.js';
import { ReconciliationService } from '../src/money/reconciliation.service.js';
import { AdminOrdersService, stuckLimits } from '../src/orders/admin-orders.service.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { DEFAULT_APP_SETTINGS } from '../src/settings/defaults.js';
import { loginAdmin } from './helpers/admin.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { createDistrict, resetDatabase } from './helpers/db.js';
import { drainOutbox, onlineRider, packedOrder, placedOrder } from './helpers/flows.js';
import { setupMarket } from './helpers/market.js';

const MAILPIT = `http://127.0.0.1:${process.env.MAIL_UI_PORT ?? '8025'}/api/v1`;
const RUN = `${Date.now()}`;
let mailbox = 0;
const newRecipient = () => `alerts-${RUN}-${++mailbox}@qareebgo.test`;

type MailpitMessage = { ID: string; Subject: string; To: { Address: string }[] };

/** Messages Mailpit holds for this recipient (waits briefly for late ones). */
async function inbox(address: string, expected?: number): Promise<MailpitMessage[]> {
	let messages: MailpitMessage[] = [];
	for (let i = 0; i < 20; i++) {
		const res = await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:${address}`)}`);
		messages = ((await res.json()) as { messages: MailpitMessage[] }).messages;
		if (expected === undefined || messages.length >= expected) break;
		await new Promise((r) => setTimeout(r, 100));
	}
	return messages;
}
const messageText = async (id: string) =>
	((await (await fetch(`${MAILPIT}/message/${id}`)).json()) as { Text: string }).Text;

describe('staff alerts: bell and email (API-003, D-117)', () => {
	let t: TestApp;
	let m: Awaited<ReturnType<typeof setupMarket>>;

	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(async () => t.close());
	beforeEach(async () => {
		await resetDatabase(t.prisma, t.redis);
		t.app.get(CategoryIndexService).invalidate();
		t.app.get(SettingsService).clearCache();
		m = await setupMarket(t);
	});

	async function emailTo(recipients: string[], maxPerHour = 20) {
		await t.prisma.appSetting.upsert({
			where: { key: 'alerts.email' },
			create: { key: 'alerts.email', value: { recipients, maxPerHour } },
			update: { value: { recipients, maxPerHour } },
		});
		t.app.get(SettingsService).clearCache();
	}
	const fireReminder = (orderId: string) =>
		t.app.get(TimersService).fire({ timer: 'order.shop-reminder', entityId: orderId, version: 1 });
	/** Pretend the order was placed `minutes` ago. */
	const agePlaced = (orderId: string, minutes: number) =>
		t.prisma.order.update({
			where: { id: orderId },
			data: { placedAt: new Date(Date.now() - minutes * 60_000) },
		});
	const alertsOf = (orderId: string) =>
		t.prisma.staffAlert.findMany({ where: { orderId }, orderBy: { createdAt: 'asc' } });

	describe('stuck timing (replaces D-109 / the old 7 minutes)', () => {
		it('a silent shop is stuck from the reminder, before the 5-minute auto-cancel', async () => {
			const timers = DEFAULT_APP_SETTINGS['order.timers'];
			const placedLimit = stuckLimits(timers).PLACED ?? Infinity;
			expect(placedLimit).toBeLessThan(timers.shopResponseMinutes);
			// Even if someone sets the reminder after the auto-cancel, stuck still comes first.
			expect(stuckLimits({ shopReminderMinutes: 9, shopResponseMinutes: 5 }).PLACED).toBeLessThan(
				5,
			);

			const p = await m.product('rice');
			const o = await placedOrder(t, m, p.id);
			await agePlaced(o.id, 3); // 3 minutes silent: not cancelled yet (5), already stuck (2)
			const ops = await loginAdmin(t, 'ops-stuck@qareebgo.test', 'OPS');
			const counts = await request(t.http).get('/v1/admin/orders/counts').set(ops.auth).expect(200);
			expect(counts.body.STUCK).toBe(1);
			const board = await request(t.http)
				.get('/v1/admin/orders?stuck=true')
				.set(ops.auth)
				.expect(200);
			expect(board.body.items.map((i: { id: string; stuck: boolean }) => [i.id, i.stuck])).toEqual([
				[o.id, true],
			]);
			expect((await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe(
				'PLACED',
			);
		});

		it('the 2-minute reminder raises a lasting ORDER_STUCK alert; accepting the order clears it', async () => {
			const p = await m.product('rice');
			const o = await placedOrder(t, m, p.id);
			await fireReminder(o.id);
			expect((await alertsOf(o.id)).map((a) => [a.kind, a.resolvedAt])).toEqual([
				['ORDER_STUCK', null],
			]);
			await request(t.http)
				.post(`/v1/shop/orders/${o.id}/accept`)
				.set(m.owner.auth)
				.send({ prepMinutes: 10 })
				.expect(200);
			expect((await alertsOf(o.id))[0]?.resolvedAt).not.toBeNull();
		});

		it('the 5-minute sweep alerts other stuck orders once', async () => {
			const p = await m.product('rice');
			const o = await packedOrder(t, m, p.id); // READY_FOR_PICKUP
			await t.prisma.order.update({
				where: { id: o.id },
				data: { readyAt: new Date(Date.now() - 60 * 60_000) },
			});
			const svc = t.app.get(AdminOrdersService);
			expect(await svc.alertStuck()).toBe(1);
			expect(await svc.alertStuck()).toBe(0);
			expect((await alertsOf(o.id)).map((a) => a.kind)).toEqual(['ORDER_STUCK']);
		});
	});

	it('a missed acknowledgement becomes a SHOP_NOT_ACKNOWLEDGED alert in the bell', async () => {
		const p = await m.product('rice');
		const o = await placedOrder(t, m, p.id);
		await drainOutbox(t); // the shop's "new order" notification
		const note = await t.prisma.notification.findFirstOrThrow({
			where: { userId: m.owner.userId },
			orderBy: { id: 'desc' },
		});
		await t.app.get(TimersService).fire({
			timer: 'notify.ack-check',
			entityId: note.id,
			version: 1,
			data: { userId: m.owner.userId, channel: 'orders', orderId: o.id },
		});
		const ops = await loginAdmin(t, 'ops-ack@qareebgo.test', 'OPS');
		const bell = await request(t.http).get('/v1/admin/alerts').set(ops.auth).expect(200);
		expect(bell.body.open).toBe(1);
		expect(bell.body.items[0]).toMatchObject({
			kind: 'SHOP_NOT_ACKNOWLEDGED',
			orderId: o.id,
			orderNo: o.orderNo,
			emailed: false,
		});
	});

	it('no rider found a second time raises NO_RIDER_FOUND_AGAIN; a rider taking the job clears it', async () => {
		const p = await m.product('rice');
		const o = await packedOrder(t, m, p.id);
		await request(t.http)
			.post(`/v1/shop/orders/${o.id}/request-rider`)
			.set(m.owner.auth)
			.send({ sizeClass: 'M', cashToCollectPaisa: 0 })
			.expect(200);
		const d = await t.prisma.delivery.findUniqueOrThrow({ where: { orderId: o.id } });
		expect(d.status).toBe('NO_RIDER_FOUND');
		expect(await alertsOf(o.id)).toEqual([]); // the first time: the shop decides
		await request(t.http)
			.post(`/v1/shop/orders/${o.id}/dispatch/retry`)
			.set(m.owner.auth)
			.send({ bumpPaisa: 0 })
			.expect(200);
		expect((await alertsOf(o.id)).map((a) => [a.kind, a.resolvedAt])).toEqual([
			['NO_RIDER_FOUND_AGAIN', null],
		]);
		const r = await onlineRider(t, m, '03002220009');
		await request(t.http)
			.post(`/v1/shop/orders/${o.id}/dispatch/retry`)
			.set(m.owner.auth)
			.send({ bumpPaisa: 0 })
			.expect(200);
		await request(t.http)
			.post(`/v1/deliveries/${d.id}/accept`)
			.set(r.auth)
			.set('Idempotency-Key', 'alerts-accept-000000001')
			.expect(200);
		expect((await alertsOf(o.id))[0]?.resolvedAt).not.toBeNull();
	});

	describe('email', () => {
		it('one email per order per alert type, in Mailpit, even when raised again or retried', async () => {
			const to = newRecipient();
			await emailTo([to]);
			const p = await m.product('rice');
			const o = await placedOrder(t, m, p.id);
			await fireReminder(o.id);
			await drainOutbox(t);
			// The worker retries the event, and the alert is resolved and raised again.
			await t.prisma.outboxEvent.updateMany({ data: { publishedAt: null } });
			await drainOutbox(t);
			const ops = await loginAdmin(t, 'ops-mail@qareebgo.test', 'OPS');
			const [alert] = await alertsOf(o.id);
			await request(t.http).post(`/v1/admin/alerts/${alert?.id}/resolve`).set(ops.auth).expect(204);
			await fireReminder(o.id);
			await drainOutbox(t);

			const mails = await inbox(to, 1);
			expect(mails).toHaveLength(1);
			expect(mails[0]?.Subject).toBe(
				`QareebGo alert: Order is stuck — it has not moved for too long — order ${o.orderNo}`,
			);
			expect(await messageText(mails[0]?.ID ?? '')).toContain(
				`http://127.0.0.1:3100/orders/${o.id}`,
			);
			expect((await alertsOf(o.id))[0]).toMatchObject({ resolvedAt: null });
			expect((await alertsOf(o.id))[0]?.emailedAt).not.toBeNull();
		});

		it('at most maxPerHour emails an hour; the rest stay in the bell, marked not emailed', async () => {
			const to = newRecipient();
			await emailTo([to], 3);
			const p = await m.product('rice');
			const orders = [];
			for (let i = 0; i < 5; i++) orders.push(await placedOrder(t, m, p.id));
			for (const o of orders) await fireReminder(o.id);
			await drainOutbox(t);

			expect(await inbox(to, 3)).toHaveLength(3);
			const rows = await t.prisma.staffAlert.findMany({ where: { kind: 'ORDER_STUCK' } });
			expect(rows.filter((a) => a.emailedAt)).toHaveLength(3);
			expect(rows.filter((a) => a.emailSuppressedAt)).toHaveLength(2);
			const ops = await loginAdmin(t, 'ops-cap@qareebgo.test', 'OPS');
			const bell = await request(t.http).get('/v1/admin/alerts').set(ops.auth).expect(200);
			expect(bell.body.open).toBe(5);
			expect(bell.body.items.filter((i: { emailed: boolean }) => !i.emailed)).toHaveLength(2);
		});

		it('the email carries no names, phone numbers or address — order number and link only', async () => {
			const to = newRecipient();
			await emailTo([to]);
			await t.prisma.user.update({
				where: { id: m.buyer.userId },
				data: { fullName: 'Zarghuna Buyerjan' },
			});
			await t.prisma.user.update({
				where: { id: m.owner.userId },
				data: { fullName: 'Qudratullah Ownerkhan' },
			});
			await t.prisma.shop.update({
				where: { id: m.shop.id },
				data: { name: 'Shahzeb Kiryana Unique' },
			});
			const p = await m.product('rice');
			const o = await placedOrder(t, m, p.id);
			await fireReminder(o.id);
			await drainOutbox(t);

			const [mail] = await inbox(to, 1);
			const text = `${mail?.Subject}\n${await messageText(mail?.ID ?? '')}`;
			expect(text).toContain(o.orderNo);
			const order = await t.prisma.order.findUniqueOrThrow({ where: { id: o.id } });
			const addressParts = Object.values(order.addressSnapshot as Record<string, unknown>)
				.filter((v): v is string => typeof v === 'string' && v.length >= 4)
				.filter((v) => !/^[0-9a-f-]{36}$/i.test(v));
			expect(addressParts.length).toBeGreaterThan(0);
			for (const secret of [
				'Zarghuna',
				'Buyerjan',
				'Qudratullah',
				'Shahzeb',
				'3001110001',
				'3001110002',
				...addressParts,
			])
				expect(text, secret).not.toContain(secret);
		});

		it('no recipients set: nothing is emailed (the alert still shows)', async () => {
			const p = await m.product('rice');
			const o = await placedOrder(t, m, p.id);
			await fireReminder(o.id);
			await drainOutbox(t);
			const [alert] = await alertsOf(o.id);
			expect(alert).toMatchObject({ emailedAt: null, emailSuppressedAt: null });
			expect(await t.app.get(StaffAlertsService).email(alert?.id ?? '')).toBe('skipped');
		});

		it('outside production, SMTP_URL must be the local mail catcher', () => {
			const base = { ...process.env, NODE_ENV: 'development', MAIL_PROVIDER: 'smtp' };
			expect(() => parseEnv({ ...base, SMTP_URL: 'smtp://smtp.gmail.com:587' })).toThrow(
				/SMTP_URL: outside production must point at the local mail catcher/,
			);
			expect(() => parseEnv({ ...base, SMTP_URL: 'smtps://user:pw@mail.example.com:465' })).toThrow(
				EnvError,
			);
			expect(() => parseEnv({ ...base, SMTP_URL: '' })).toThrow(/SMTP_URL: is required/);
			expect(parseEnv({ ...base, SMTP_URL: 'smtp://127.0.0.1:1025' }).SMTP_URL).toBe(
				'smtp://127.0.0.1:1025',
			);
			expect(parseEnv({ ...base, SMTP_URL: 'smtp://mail:1025' }).MAIL_PROVIDER).toBe('smtp');
		});
	});

	describe('bell and resolve: permissions and districts', () => {
		it('district staff see and resolve only their alerts; resolving needs orders.manage and is audited', async () => {
			const p = await m.product('rice');
			const o = await placedOrder(t, m, p.id);
			await fireReminder(o.id);
			const [alert] = await alertsOf(o.id);
			const elsewhere = await createDistrict(t.prisma, 'alerts-elsewhere');
			const other = await loginAdmin(t, 'ops-other@qareebgo.test', 'OPS', [elsewhere.id]);
			const own = await loginAdmin(t, 'ops-own@qareebgo.test', 'OPS', [m.district.id]);
			const support = await loginAdmin(t, 'support-alerts@qareebgo.test', 'SUPPORT');

			expect(
				(await request(t.http).get('/v1/admin/alerts').set(other.auth).expect(200)).body,
			).toEqual({ open: 0, items: [] });
			await request(t.http)
				.post(`/v1/admin/alerts/${alert?.id}/resolve`)
				.set(other.auth)
				.expect(404);
			await request(t.http)
				.post(`/v1/admin/alerts/${alert?.id}/resolve`)
				.set(support.auth)
				.expect(403);
			await request(t.http)
				.post(`/v1/admin/alerts/${crypto.randomUUID()}/resolve`)
				.set(own.auth)
				.expect(404);
			expect((await alertsOf(o.id))[0]?.resolvedAt).toBeNull();

			expect(
				(await request(t.http).get('/v1/admin/alerts').set(support.auth).expect(200)).body.open,
			).toBe(1);
			await request(t.http).post(`/v1/admin/alerts/${alert?.id}/resolve`).set(own.auth).expect(204);
			await request(t.http).post(`/v1/admin/alerts/${alert?.id}/resolve`).set(own.auth).expect(204);
			expect((await alertsOf(o.id))[0]).toMatchObject({ resolvedBy: own.adminId });
			expect(
				await t.prisma.auditLog.count({ where: { action: 'alert.resolve', entityId: alert?.id } }),
			).toBe(2);
			expect(
				(await request(t.http).get('/v1/admin/alerts').set(own.auth).expect(200)).body.open,
			).toBe(0);
		});

		it('a failed money check alerts all-district staff only, and emails without account details', async () => {
			const to = newRecipient();
			await emailTo([to]);
			const r = await onlineRider(t, m, '03002220010');
			// A rider cash figure that does not match the ledger: the nightly check reports (and fixes) it.
			await t.prisma.riderProfile.update({
				where: { id: r.rider.id },
				data: { cashInHandPaisa: 12_345n },
			});
			const run = await t.app.get(ReconciliationService).run();
			expect(run.ok).toBe(false);
			await drainOutbox(t);

			const all = await loginAdmin(t, 'finance-all@qareebgo.test', 'FINANCE');
			const district = await loginAdmin(t, 'ops-district@qareebgo.test', 'OPS', [m.district.id]);
			const bell = await request(t.http).get('/v1/admin/alerts').set(all.auth).expect(200);
			expect(bell.body.items).toMatchObject([
				{
					kind: 'RECONCILIATION_FAILED',
					orderId: null,
					reconciliationRunId: run.id,
					emailed: true,
				},
			]);
			expect(
				(await request(t.http).get('/v1/admin/alerts').set(district.auth).expect(200)).body.open,
			).toBe(0);
			const [mail] = await inbox(to, 1);
			expect(mail?.Subject).toBe('QareebGo alert: Nightly money check found a problem');
			const text = await messageText(mail?.ID ?? '');
			expect(text).toContain('http://127.0.0.1:3100/finance');
			expect(text).not.toContain('12345');
		});
	});
});
