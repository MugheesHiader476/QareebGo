/**
 * Notifications (task 3.5; docs/plan/12): one call writes the inbox row, sends push to the
 * person's phones and a live `notification` hint. No SMS (D-089): push + inbox only.
 *
 *  - Text in the recipient's language (Urdu default), from packages/shared templates.
 *  - Idempotent per (event, person, template): an event handled twice never notifies twice.
 *  - Shop "new order" push waits for the phone's acknowledgement; no ack in 60 s → the push rings
 *    once more and the staff orders board gets a live "not acknowledged" alert.
 *  - No phone numbers, codes or tokens in logs.
 */
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import {
	type NotificationKey,
	type NotificationValues,
	TEST_RING_LIMIT,
	renderNotification,
} from '@qareebgo/shared';
import { v7 as uuidv7 } from 'uuid';
import type { AuthUser } from '../auth/auth-context.js';
import { StaffAlertsService } from '../alerts/staff-alerts.service.js';
import { AppError } from '../common/app-error.js';
import { RateLimitService } from '../common/rate-limit.service.js';
import { type TimerJob, TimersService } from '../events/timers.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { rooms, RealtimeService } from '../realtime/realtime.service.js';
import { RedisService } from '../redis/redis.service.js';
import { PushProvider, type PushChannel } from './push.provider.js';

export const ACK_WAIT_SECONDS = 60;
const ackKey = (notificationId: string) => `notif:ack:${notificationId}`;

export type NotifyOptions = {
	/** Event id: makes the call safe to repeat. */
	eventId: string;
	push?: PushChannel | false;
	/** Wait for the app's acknowledgement; if it never comes, push again and alert staff. */
	repushIfNoAck?: boolean;
	data?: Record<string, string>;
};

@Injectable()
export class NotificationsService implements OnModuleInit {
	private readonly logger = new Logger('Notifications');

	constructor(
		private readonly alerts: StaffAlertsService,
		private readonly prisma: PrismaService,
		private readonly redis: RedisService,
		private readonly push: PushProvider,
		private readonly timers: TimersService,
		private readonly realtime: RealtimeService,
		private readonly rateLimit: RateLimitService,
	) {}

	onModuleInit(): void {
		this.timers.handle('notify.ack-check', (job) => this.onAckCheck(job));
	}

	async notify(
		userId: string,
		key: NotificationKey,
		values: NotificationValues,
		opts: NotifyOptions,
	): Promise<string | null> {
		const user = await this.prisma.user.findUnique({
			where: { id: userId },
			select: {
				preferredLang: true,
				status: true,
				devices: { select: { fcmToken: true } },
			},
		});
		if (!user || user.status !== 'ACTIVE') return null;
		const text = renderNotification(key, user.preferredLang, values);
		const data = { type: key, ...(opts.data ?? {}) };

		let notificationId: string;
		try {
			const row = await this.prisma.notification.create({
				data: {
					userId,
					type: key,
					title: text.title,
					body: text.body,
					data,
					dedupeKey: `${opts.eventId}:${userId}:${key}`,
				},
			});
			notificationId = row.id;
		} catch (error) {
			// Already handled this event for this person (retry of the same job): do nothing more.
			if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
				return null;
			throw error;
		}

		this.realtime.emit([rooms.user(userId)], 'notification', {
			id: notificationId,
			title: text.title,
			body: text.body,
			data,
		});

		if (opts.push) await this.sendPush(user.devices, text, opts.push, { ...data, notificationId });
		if (opts.repushIfNoAck && opts.push) {
			await this.timers.schedule(
				{
					timer: 'notify.ack-check',
					entityId: notificationId,
					version: 1,
					data: { userId, channel: opts.push, orderId: opts.data?.orderId ?? null },
				},
				new Date(Date.now() + ACK_WAIT_SECONDS * 1000),
			);
		}
		return notificationId;
	}

	private async sendPush(
		devices: { fcmToken: string | null }[],
		text: { title: string; body: string },
		channel: PushChannel,
		data: Record<string, string>,
	) {
		const tokens = devices.map((d) => d.fcmToken).filter((t): t is string => Boolean(t));
		if (!tokens.length) return;
		const { invalid } = await this.push.send(tokens, { ...text, channel, data });
		// Phones that uninstalled the app: forget their tokens (12 §4).
		if (invalid.length)
			await this.prisma.device.updateMany({
				where: { fcmToken: { in: invalid } },
				data: { fcmToken: null },
			});
	}

	/**
	 * No acknowledgement from the phone in time (only while still relevant): ring once more and put a
	 * live alert on the staff orders board, so a person can phone the shop. Replaces the SMS fallback.
	 */
	private async onAckCheck(job: TimerJob) {
		if ((await this.redis.client.exists(ackKey(job.entityId))) === 1) return;
		// channel is missing on timers queued before D-089 (they carried an SMS): new orders ring.
		const data = job.data as { userId: string; channel?: PushChannel; orderId: string | null };
		if (data.orderId) {
			const order = await this.prisma.order.findUnique({
				where: { id: data.orderId },
				select: { id: true, status: true, districtId: true },
			});
			if (order?.status !== 'PLACED') return;
			// Lasting alert in the bell (and email), not only a live hint (D-117).
			await this.prisma.$transaction((tx) =>
				this.alerts.raise(tx, 'SHOP_NOT_ACKNOWLEDGED', { order }),
			);
		}
		const [row, user] = await Promise.all([
			this.prisma.notification.findUnique({
				where: { id: job.entityId },
				select: { title: true, body: true, data: true },
			}),
			this.prisma.user.findUnique({
				where: { id: data.userId },
				select: { status: true, devices: { select: { fcmToken: true } } },
			}),
		]);
		if (!row || user?.status !== 'ACTIVE') return;
		await this.sendPush(user.devices, row, data.channel ?? 'orders', {
			...(row.data as Record<string, string>),
			notificationId: job.entityId,
			repeat: '1',
		});
		if (data.orderId)
			this.realtime.emit([rooms.adminOrders], 'order.alert', {
				orderId: data.orderId,
				reason: 'SHOP_NOT_ACKNOWLEDGED',
			});
	}

	/**
	 * "Test ring" from the battery-saver guide (D-096): one push to the caller's OWN phones on the
	 * channel their real alerts use (shop → orders, rider → jobs, buyer → updates). Rate-limited.
	 */
	async testRing(user: AuthUser): Promise<{ devices: number; channel: PushChannel }> {
		await this.rateLimit.consume(
			`test-ring:${user.id}`,
			TEST_RING_LIMIT.count,
			TEST_RING_LIMIT.windowSeconds,
		);
		const channel: PushChannel = user.roles.includes('SHOP_OWNER')
			? 'orders'
			: user.roles.includes('RIDER')
				? 'jobs'
				: 'updates';
		const devices = await this.prisma.device.count({
			where: { userId: user.id, fcmToken: { not: null } },
		});
		await this.notify(user.id, 'testRing', {}, { eventId: uuidv7(), push: channel });
		return { devices, channel };
	}

	// ───────────────────────────── inbox (app) ─────────────────────────────

	async ack(user: AuthUser, notificationId: string): Promise<void> {
		const row = await this.prisma.notification.findFirst({
			where: { id: notificationId, userId: user.id },
			select: { id: true },
		});
		if (!row) throw AppError.notFound('NOTIFICATION_NOT_FOUND');
		await this.redis.client.set(ackKey(notificationId), '1', 'EX', 3600);
	}

	async list(user: AuthUser, q: { limit: number; cursor?: string }) {
		const [rows, unread] = await Promise.all([
			this.prisma.notification.findMany({
				where: { userId: user.id, ...(q.cursor ? { id: { lt: q.cursor } } : {}) },
				orderBy: { id: 'desc' },
				take: q.limit + 1,
			}),
			this.prisma.notification.count({ where: { userId: user.id, readAt: null } }),
		]);
		const page = rows.slice(0, q.limit);
		return {
			items: page.map((n) => ({
				id: n.id,
				type: n.type,
				title: n.title,
				body: n.body,
				data: (n.data as Record<string, unknown> | null) ?? null,
				readAt: n.readAt?.toISOString() ?? null,
				createdAt: n.createdAt.toISOString(),
			})),
			nextCursor: rows.length > q.limit ? (page.at(-1)?.id ?? null) : null,
			unread,
		};
	}

	async markRead(user: AuthUser, notificationId?: string): Promise<void> {
		if (notificationId) {
			const updated = await this.prisma.notification.updateMany({
				where: { id: notificationId, userId: user.id, readAt: null },
				data: { readAt: new Date() },
			});
			if (!updated.count) {
				const exists = await this.prisma.notification.count({
					where: { id: notificationId, userId: user.id },
				});
				if (!exists) throw AppError.notFound('NOTIFICATION_NOT_FOUND');
			}
			return;
		}
		await this.prisma.notification.updateMany({
			where: { userId: user.id, readAt: null },
			data: { readAt: new Date() },
		});
	}
}
