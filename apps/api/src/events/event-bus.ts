/**
 * Routes published events to the modules that care about them (worker process).
 * Modules register in `onModuleInit`:  bus.on('order.placed', (e) => this.notifyShop(e))
 * Handlers must be idempotent: the same event can arrive twice. Use `event.eventId`.
 */
import { Injectable, Logger } from '@nestjs/common';
import type { PublishedEvent } from './outbox.service.js';

export type EventHandler = (event: PublishedEvent) => Promise<void> | void;

@Injectable()
export class EventBus {
	private readonly logger = new Logger('EventBus');
	private readonly handlers = new Map<string, EventHandler[]>();

	on(eventType: string, handler: EventHandler): void {
		const list = this.handlers.get(eventType) ?? [];
		list.push(handler);
		this.handlers.set(eventType, list);
	}

	/** Runs every handler; if one fails the job fails and BullMQ retries it (handlers are idempotent). */
	async dispatch(event: PublishedEvent): Promise<number> {
		const list = this.handlers.get(event.eventType) ?? [];
		if (list.length === 0) {
			this.logger.debug({ eventType: event.eventType }, 'No handlers for event');
			return 0;
		}
		for (const handler of list) await handler(event);
		return list.length;
	}

	handlerCount(eventType: string): number {
		return this.handlers.get(eventType)?.length ?? 0;
	}
}
