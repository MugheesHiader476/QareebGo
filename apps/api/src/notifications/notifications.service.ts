/**
 * Notifications (task 3.5; docs/plan/12): one call writes the inbox row, sends push to the
 * person's phones, optionally an SMS, and a live `notification` hint.
 *
 *  - Text in the recipient's language (Urdu default), from packages/shared templates.
 *  - Idempotent per (event, person, template): an event handled twice never notifies twice.
 *  - Shop "new order" push waits for the phone's acknowledgement; no ack in 60 s → SMS.
 *  - No phone numbers, codes or tokens in logs.
 */
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { type NotificationKey, renderNotification, renderSms, type SmsKey } from '@qareebgo/shared';
import type { AuthUser } from '../auth/auth-context.js';
import { AppError } from '../common/app-error.js';
import { type TimerJob, TimersService } from '../events/timers.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { rooms, RealtimeService } from '../realtime/realtime.service.js';
import { RedisService } from '../redis/redis.service.js';
import { PushProvider, type PushChannel } from './push.provider.js';
import { SmsProvider } from './sms.provider.js';

export const ACK_WAIT_SECONDS = 60;
const ackKey = (notificationId: string) => `notif:ack:${notificationId}`;

export type NotifyOptions = {
	/** Event id: makes the call safe to repeat. */
	eventId: string;
	push?: PushChannel | false;
	sms?: { key: SmsKey; values?: Record<string, string | number> };
	/** Wait for the app's acknowledgement and send this SMS if it never comes. */
	smsIfNoAck?: { key: SmsKey; values?: Record<string, string | number> };
	data?: Record<string, string>;
};

@Injectable()
export class NotificationsService implements OnModuleInit {
	private readonly logger = new Logger('Notifications');

	constructor(
		private readonly prisma: PrismaService,
		private readonly redis: RedisService,
		private readonly push: PushProvider,
		private readonly sms: SmsProvider,
		private readonly timers: TimersService,
		private readonly realtime: RealtimeService,
	) {}

	onModuleInit(): void {
		this.timers.handle('notify.ack-check', (job) => this.onAckCheck(job));
	}

	async notify(
		userId: string,
		key: NotificationKey,
		values: Record<string, string | number>,
		opts: NotifyOptions,
	): Promise<string | null> {
		const user = await this.prisma.user.findUnique({
			where: { id: userId },
			select: {
				preferredLang: true,
				phoneE164: true,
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

		if (opts.push) {
			const tokens = user.devices.map((d) => d.fcmToken).filter((t): t is string => Boolean(t));
			if (tokens.length) {
				const { invalid } = await this.push.send(tokens, {
					title: text.title,
					body: text.body,
					channel: opts.push,
					data: { ...data, notificationId },
				});
				// Phones that uninstalled the app: forget their tokens (12 §4).
				if (invalid.length)
					await this.prisma.device.updateMany({
						where: { fcmToken: { in: invalid } },
						data: { fcmToken: null },
					});
			}
		}
		if (opts.sms) await this.sendSms(user.phoneE164, user.preferredLang, opts.sms);
		if (opts.smsIfNoAck) {
			await this.timers.schedule(
				{
					timer: 'notify.ack-check',
					entityId: notificationId,
					version: 1,
					data: { userId, sms: opts.smsIfNoAck, orderId: opts.data?.orderId ?? null },
				},
				new Date(Date.now() + ACK_WAIT_SECONDS * 1000),
			);
		}
		return notificationId;
	}

	private async sendSms(
		phone: string,
		lang: 'ur' | 'en',
		sms: { key: SmsKey; values?: Record<string, string | number> },
	) {
		try {
			await this.sms.send(phone, renderSms(sms.key, lang, sms.values ?? {}));
		} catch (error) {
			this.logger.warn({ error: (error as Error).name, sms: sms.key }, 'SMS failed');
		}
	}

	/** No acknowledgement from the phone in time → SMS fallback (only while still relevant). */
	private async onAckCheck(job: TimerJob) {
		if ((await this.redis.client.exists(ackKey(job.entityId))) === 1) return;
		const data = job.data as {
			userId: string;
			sms: { key: SmsKey; values?: Record<string, string | number> };
			orderId: string | null;
		};
		if (data.orderId) {
			const order = await this.prisma.order.findUnique({
				where: { id: data.orderId },
				select: { status: true },
			});
			if (order?.status !== 'PLACED') return;
		}
		const user = await this.prisma.user.findUnique({
			where: { id: data.userId },
			select: { phoneE164: true, preferredLang: true },
		});
		if (user) await this.sendSms(user.phoneE164, user.preferredLang, data.sms);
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
