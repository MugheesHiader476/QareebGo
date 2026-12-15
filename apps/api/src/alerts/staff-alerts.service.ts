/**
 * Staff alerts (D-114, D-117; audit API-003): things a person must look at now. Shown in the panel
 * bell and on the orders board; each alert is emailed once to the addresses in
 * `app_settings['alerts.email']`, at most `maxPerHour` emails per rolling hour (the rest still show in
 * the bell and are marked suppressed).
 *
 *  - One alert per kind and subject (`order:<id>` / `reconciliation:<run id>`). Raising it again while
 *    open does nothing; raising a resolved one reopens it but never emails again ("one email per order
 *    per alert type").
 *  - Raised inside the caller's transaction with an outbox event; the email goes from the worker.
 *  - Emails carry the alert kind, the order number and a panel link only — no names, phones,
 *    addresses or CNIC. Recipient addresses are never logged.
 */
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import {
	type AdminAlertList,
	alertEmailSettings,
	type OrderStatus,
	STAFF_ALERT_TEXT,
	type StaffAlertKind,
} from '@qareebgo/shared';
import { v7 as uuidv7 } from 'uuid';
import type { AuthAdmin } from '../auth/auth-context.js';
import { AppError } from '../common/app-error.js';
import { InjectEnv } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { EventBus } from '../events/event-bus.js';
import { OutboxService, type PublishedEvent } from '../events/outbox.service.js';
import { PrismaService, type Db } from '../prisma/prisma.service.js';
import { rooms, RealtimeService } from '../realtime/realtime.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { MailProvider } from './mail.provider.js';

/** Orders still running: only their alerts show (a finished order needs nobody). */
export const RUNNING_ORDER_STATUSES: OrderStatus[] = [
	'PLACED',
	'CONFIRMED',
	'READY_FOR_PICKUP',
	'OUT_FOR_DELIVERY',
	'DELIVERY_FAILED',
];

export type AlertSubject =
	{ order: { id: string; districtId: string } } | { reconciliationRunId: string };

const HOUR_MS = 3_600_000;
const EMAIL_LOCK = 'staff_alert_email';

/**
 * Raise an alert in the caller's transaction. Returns true when it was created or reopened (then an
 * outbox event asks the worker to email it). Safe to call twice; never throws on a duplicate.
 */
export async function raiseStaffAlert(
	tx: Db,
	outbox: OutboxService,
	kind: StaffAlertKind,
	subject: AlertSubject,
): Promise<boolean> {
	const order = 'order' in subject ? subject.order : null;
	const runId = 'reconciliationRunId' in subject ? subject.reconciliationRunId : null;
	const key = order ? `order:${order.id}` : `reconciliation:${runId}`;
	const rows = await tx.$queryRaw<{ id: string }[]>`
		INSERT INTO staff_alerts (id, kind, dedupe_key, order_id, reconciliation_run_id, district_id)
		VALUES (${uuidv7()}::uuid, ${kind}::"StaffAlertKind", ${key}, ${order?.id ?? null}::uuid,
			${runId}::uuid, ${order?.districtId ?? null}::uuid)
		ON CONFLICT (kind, dedupe_key) DO UPDATE
		SET resolved_at = NULL, resolved_by = NULL, created_at = now()
		WHERE staff_alerts.resolved_at IS NOT NULL
		RETURNING id`;
	const id = rows[0]?.id;
	if (!id) return false;
	await outbox.add(tx, {
		aggregateType: 'staff_alert',
		aggregateId: id,
		eventType: 'staff.alert',
		payload: { alertId: id, kind, orderId: order?.id ?? null },
	});
	return true;
}

/** The system closes alerts that no longer apply (the order moved on, a rider was found). */
export async function resolveStaffAlerts(
	tx: Db,
	orderId: string,
	kinds: readonly StaffAlertKind[],
): Promise<void> {
	await tx.staffAlert.updateMany({
		where: { orderId, kind: { in: [...kinds] }, resolvedAt: null },
		data: { resolvedAt: new Date() },
	});
}

@Injectable()
export class StaffAlertsService implements OnModuleInit {
	private readonly logger = new Logger('StaffAlerts');

	constructor(
		private readonly prisma: PrismaService,
		private readonly outbox: OutboxService,
		private readonly bus: EventBus,
		private readonly settings: SettingsService,
		private readonly mail: MailProvider,
		private readonly realtime: RealtimeService,
		@InjectEnv() private readonly env: Env,
	) {}

	onModuleInit(): void {
		this.bus.on('staff.alert', (e) => this.onRaised(e));
	}

	raise(tx: Db, kind: StaffAlertKind, subject: AlertSubject): Promise<boolean> {
		return raiseStaffAlert(tx, this.outbox, kind, subject);
	}

	// ───────────────────────────── email (worker) ─────────────────────────────

	/** Worker: live hint for the board, then the email (once, within the hourly cap). */
	async onRaised(e: PublishedEvent): Promise<void> {
		const { alertId, kind, orderId } = e.payload as {
			alertId: string;
			kind: StaffAlertKind;
			orderId: string | null;
		};
		if (orderId) this.realtime.emit([rooms.adminOrders], 'order.alert', { orderId, reason: kind });
		await this.email(alertId);
	}

	/** Returns what happened (for tests and logs): sent, suppressed (cap) or skipped. */
	async email(alertId: string): Promise<'sent' | 'suppressed' | 'skipped'> {
		const parsed = alertEmailSettings.safeParse(await this.settings.get('alerts.email'));
		if (!parsed.success) {
			this.logger.warn('alerts.email setting is not valid; no alert email sent');
			return 'skipped';
		}
		const cfg = parsed.data;
		if (!cfg.recipients.length) return 'skipped';
		// One sender at a time (advisory lock), so the hourly count and the "emailed once" mark cannot race.
		// The mark is written before sending in the same transaction: a failed send rolls it back and the
		// outbox retries the event.
		return this.prisma.$transaction(
			async (tx) => {
				await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${EMAIL_LOCK}))`;
				const a = await tx.staffAlert.findUnique({
					where: { id: alertId },
					include: { order: { select: { orderNo: true } } },
				});
				if (!a || a.emailedAt || a.emailSuppressedAt || a.resolvedAt) return 'skipped';
				const now = new Date();
				const lastHour = await tx.staffAlert.count({
					where: { emailedAt: { gt: new Date(now.getTime() - HOUR_MS) } },
				});
				if (lastHour >= cfg.maxPerHour) {
					await tx.staffAlert.update({ where: { id: a.id }, data: { emailSuppressedAt: now } });
					this.logger.warn({ alertId: a.id, kind: a.kind }, 'Alert email over the hourly cap');
					return 'suppressed';
				}
				const open = await tx.staffAlert.count({ where: { resolvedAt: null } });
				await tx.staffAlert.update({ where: { id: a.id }, data: { emailedAt: now } });
				await this.mail.send({
					to: cfg.recipients,
					...this.message(a.kind, a.orderId, a.order?.orderNo ?? null, open),
				});
				return 'sent';
			},
			{ timeout: 30_000 },
		);
	}

	/** Subject and body: alert kind, order number and panel links only (owner's no-PII rule). */
	message(kind: StaffAlertKind, orderId: string | null, orderNo: string | null, open: number) {
		const base = this.env.ADMIN_PUBLIC_URL.replace(/\/+$/, '');
		const label = STAFF_ALERT_TEXT[kind];
		const subject = `QareebGo alert: ${label}${orderNo ? ` — order ${orderNo}` : ''}`;
		const lines = [
			label,
			'',
			orderId && orderNo
				? `Order: ${orderNo}\nOpen it in the staff panel: ${base}/orders/${orderId}`
				: `See the money checks in the staff panel: ${base}/finance`,
			'',
			`Open alerts right now: ${open} — ${base}/alerts`,
			'',
			'This email has no customer details on purpose. Sign in to the staff panel to see them.',
		];
		return { subject, text: lines.join('\n') };
	}

	// ───────────────────────────── staff panel ─────────────────────────────

	private visible(admin: AuthAdmin) {
		const orderAlerts = {
			orderId: { not: null },
			order: { status: { in: RUNNING_ORDER_STATUSES } },
			...(admin.districtIds.length ? { districtId: { in: admin.districtIds } } : {}),
		};
		// Alerts not tied to a district (money check) only for staff who see every district.
		return admin.districtIds.length
			? orderAlerts
			: { OR: [orderAlerts, { reconciliationRunId: { not: null } }] };
	}

	/** Bell: open alerts the staff member may see, newest first. */
	async list(admin: AuthAdmin): Promise<AdminAlertList> {
		const where = { resolvedAt: null, ...this.visible(admin) };
		const [open, rows] = await Promise.all([
			this.prisma.staffAlert.count({ where }),
			this.prisma.staffAlert.findMany({
				where,
				orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
				take: 50,
				include: { order: { select: { orderNo: true } } },
			}),
		]);
		return {
			open,
			items: rows.map((a) => ({
				id: a.id,
				kind: a.kind,
				orderId: a.orderId,
				orderNo: a.order?.orderNo ?? null,
				reconciliationRunId: a.reconciliationRunId,
				at: a.createdAt.toISOString(),
				emailed: a.emailedAt !== null,
			})),
		};
	}

	/** A staff member handled it. Outside their districts (or unknown) → 404; already resolved → no-op. */
	async resolve(admin: AuthAdmin, id: string): Promise<void> {
		const a = await this.prisma.staffAlert.findFirst({ where: { id, ...this.visible(admin) } });
		if (!a) throw AppError.notFound('ALERT_NOT_FOUND');
		await this.prisma.staffAlert.updateMany({
			where: { id, resolvedAt: null },
			data: { resolvedAt: new Date(), resolvedBy: admin.id },
		});
	}
}
