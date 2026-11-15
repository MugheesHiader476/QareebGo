/**
 * Transactional outbox (docs/plan/02-architecture.md §4.1).
 *
 * Services call `outbox.add(tx, …)` INSIDE the same database transaction as the change they
 * announce. The relay (worker process) later publishes unpublished rows to the `events` queue.
 * Result: "change saved ⇔ event published" — never one without the other.
 */
import { Injectable, Logger } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';
import { type Db, PrismaService } from '../prisma/prisma.service.js';
import { QUEUES, QueueService } from '../queue/queue.service.js';

export type DomainEvent<T = Record<string, unknown>> = {
	aggregateType: string;
	aggregateId: string;
	/** e.g. "user.registered", "order.placed" */
	eventType: string;
	payload: T;
};

/** What consumers receive. `eventId` is the outbox row id — use it to make handlers idempotent. */
export type PublishedEvent<T = Record<string, unknown>> = DomainEvent<T> & {
	eventId: string;
	occurredAt: string;
};

@Injectable()
export class OutboxService {
	constructor(private readonly prisma: PrismaService) {}

	/** Records an event in the caller's transaction. Returns the event id. */
	async add(db: Db, event: DomainEvent): Promise<string> {
		const id = uuidv7();
		await db.outboxEvent.create({
			data: {
				id,
				aggregateType: event.aggregateType,
				aggregateId: event.aggregateId,
				eventType: event.eventType,
				payload: event.payload as object,
			},
		});
		return id;
	}

	async pendingCount(): Promise<number> {
		return this.prisma.outboxEvent.count({ where: { publishedAt: null } });
	}
}

@Injectable()
export class OutboxRelay {
	private readonly logger = new Logger('OutboxRelay');

	constructor(
		private readonly prisma: PrismaService,
		private readonly queues: QueueService,
	) {}

	/**
	 * Publishes up to `batchSize` waiting events. Safe to run in several worker processes at
	 * once: rows are locked with SKIP LOCKED, and the queue job id = event id, so a row that is
	 * published twice (crash between publish and mark) still becomes only one job.
	 */
	async publishBatch(batchSize = 100): Promise<number> {
		return this.prisma.$transaction(async (tx) => {
			const rows = await tx.$queryRaw<
				{
					id: string;
					aggregate_type: string;
					aggregate_id: string;
					event_type: string;
					payload: Record<string, unknown>;
					created_at: Date;
				}[]
			>`
				SELECT id, aggregate_type, aggregate_id, event_type, payload, created_at
				FROM outbox
				WHERE published_at IS NULL
				ORDER BY created_at
				LIMIT ${batchSize}
				FOR UPDATE SKIP LOCKED`;
			if (rows.length === 0) return 0;

			const published: string[] = [];
			for (const row of rows) {
				const event: PublishedEvent = {
					eventId: row.id,
					occurredAt: row.created_at.toISOString(),
					aggregateType: row.aggregate_type,
					aggregateId: row.aggregate_id,
					eventType: row.event_type,
					payload: row.payload,
				};
				try {
					await this.queues.add(QUEUES.events, row.event_type, event, { jobId: row.id });
					published.push(row.id);
				} catch (error) {
					this.logger.warn({ err: error, eventId: row.id }, 'Could not publish event; will retry');
					await tx.outboxEvent.update({
						where: { id: row.id },
						data: { attempts: { increment: 1 }, lastError: String(error).slice(0, 500) },
					});
				}
			}
			if (published.length) {
				await tx.outboxEvent.updateMany({
					where: { id: { in: published } },
					data: { publishedAt: new Date() },
				});
			}
			return published.length;
		});
	}
}
