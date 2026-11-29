/** order.message → tell the other side: live (always) and a push at most every 2 min per chat. */
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { EventBus } from '../events/event-bus.js';
import type { PublishedEvent } from '../events/outbox.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { RealtimeService, rooms } from '../realtime/realtime.service.js';
import { RedisService } from '../redis/redis.service.js';

const QUIET_SECONDS = 120;

@Injectable()
export class ChatEventsHandler implements OnModuleInit {
	constructor(
		private readonly bus: EventBus,
		private readonly notifications: NotificationsService,
		private readonly realtime: RealtimeService,
		private readonly redis: RedisService,
	) {}

	onModuleInit(): void {
		this.bus.on('order.message', (e) => this.onMessage(e));
	}

	private async onMessage(event: PublishedEvent) {
		const p = event.payload as {
			orderId: string;
			orderNo: string;
			from: 'BUYER' | 'SHOP';
			toUserId: string;
			shopName: string;
		};
		this.realtime.emit([rooms.user(p.toUserId)], 'order.message', { orderId: p.orderId });
		// One push per conversation in a quiet window — a chat must not ring for every line.
		const first = await this.redis.client.set(
			`chat:notified:${p.orderId}:${p.toUserId}`,
			'1',
			'EX',
			QUIET_SECONDS,
			'NX',
		);
		if (first !== 'OK') return;
		const toShop = p.from === 'BUYER';
		await this.notifications.notify(
			p.toUserId,
			toShop ? 'chatMessageShop' : 'chatMessageBuyer',
			{ orderNo: p.orderNo, shop: p.shopName },
			{
				eventId: event.eventId,
				push: 'updates',
				data: { orderId: p.orderId, chat: '1', as: toShop ? 'shop' : 'buyer' },
			},
		);
	}
}
