/**
 * Job queues (BullMQ on Redis). The API only ADDS jobs; the worker process runs them.
 * Every job must be safe to run twice (idempotent) — retries and redeliveries happen.
 */
import { Global, Injectable, Module, type OnModuleDestroy } from '@nestjs/common';
import { type JobsOptions, Queue, Worker, type Processor } from 'bullmq';
import { reportError } from '../common/sentry.js';
import { RedisService } from '../redis/redis.service.js';

export const QUEUES = {
	/** Domain events relayed from the outbox (order.placed, user.registered …). */
	events: 'events',
	/** Delayed business timers (shop response timeout, dispatch waves …). */
	timers: 'timers',
	/** Push / SMS / in-app notifications. */
	notifications: 'notifications',
	/** Image checks and thumbnails. */
	images: 'images',
	/** Housekeeping: partitions, cleanups, reconcilers. */
	maintenance: 'maintenance',
} as const;
export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

const PREFIX = 'qg';

export const DEFAULT_JOB_OPTIONS: JobsOptions = {
	attempts: 5,
	backoff: { type: 'exponential', delay: 2_000 },
	// Keep finished job ids for a day so a re-published job with the same id is ignored.
	removeOnComplete: { age: 86_400, count: 10_000 },
	removeOnFail: { age: 7 * 86_400 },
};

@Injectable()
export class QueueService implements OnModuleDestroy {
	private readonly queues = new Map<QueueName, Queue>();
	private readonly workers: Worker[] = [];

	constructor(private readonly redis: RedisService) {}

	queue(name: QueueName): Queue {
		let queue = this.queues.get(name);
		if (!queue) {
			queue = new Queue(name, {
				connection: this.redis.bullConnection,
				prefix: PREFIX,
				defaultJobOptions: DEFAULT_JOB_OPTIONS,
			});
			this.queues.set(name, queue);
		}
		return queue;
	}

	/** Adds a job. Pass `jobId` to make re-adding the same job a no-op (no `:` allowed in ids). */
	add(name: QueueName, jobName: string, data: unknown, options: JobsOptions = {}) {
		return this.queue(name).add(jobName, data, options);
	}

	/** Starts a consumer (worker process only). */
	work(name: QueueName, processor: Processor, concurrency = 5): Worker {
		const worker = new Worker(name, processor, {
			connection: { ...this.redis.bullConnection, maxRetriesPerRequest: null },
			prefix: PREFIX,
			concurrency,
		});
		// A background job that throws is retried by BullMQ; report each failure (job name only).
		worker.on('failed', (job, error) => reportError(error, { queue: name, job: job?.name }));
		this.workers.push(worker);
		return worker;
	}

	async onModuleDestroy(): Promise<void> {
		await Promise.allSettled(this.workers.map((w) => w.close()));
		await Promise.allSettled([...this.queues.values()].map((q) => q.close()));
	}
}

@Global()
@Module({ providers: [QueueService], exports: [QueueService] })
export class QueueModule {}
