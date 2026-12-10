/**
 * Starts every background consumer in the worker process:
 *   - outbox relay loop (events → queue)
 *   - events queue → EventBus handlers
 *   - timers queue → TimersService handlers
 *   - maintenance schedule (partitions, cleanups, timer reconciliation)
 */
import {
	Injectable,
	Logger,
	type OnApplicationBootstrap,
	type OnApplicationShutdown,
} from '@nestjs/common';
import { EventBus } from '../events/event-bus.js';
import { FilesService } from '../files/files.service.js';
import { OutboxRelay, type PublishedEvent } from '../events/outbox.service.js';
import { type TimerJob, TimersService } from '../events/timers.service.js';
import { QUEUES, QueueService } from '../queue/queue.service.js';
import { MaintenanceService } from './maintenance.service.js';

const RELAY_IDLE_MS = 500;

@Injectable()
export class WorkerService implements OnApplicationBootstrap, OnApplicationShutdown {
	private readonly logger = new Logger('Worker');
	private relayRunning = false;
	private relayLoop: Promise<void> | undefined;

	constructor(
		private readonly queues: QueueService,
		private readonly relay: OutboxRelay,
		private readonly bus: EventBus,
		private readonly timers: TimersService,
		private readonly maintenance: MaintenanceService,
		private readonly files: FilesService,
	) {}

	async onApplicationBootstrap(): Promise<void> {
		this.queues.work(QUEUES.events, (job) => this.bus.dispatch(job.data as PublishedEvent), 10);
		this.queues.work(QUEUES.timers, (job) => this.timers.fire(job.data as TimerJob), 10);
		this.queues.work(QUEUES.maintenance, (job) => this.runMaintenance(job.name), 1);
		this.queues.work(
			QUEUES.images,
			(job) => this.files.processUpload((job.data as { fileId: string }).fileId),
			2,
		);

		const maintenance = this.queues.queue(QUEUES.maintenance);
		await maintenance.upsertJobScheduler(
			'partitions',
			{ pattern: '15 0 * * *' },
			{ name: 'partitions' },
		);
		await maintenance.upsertJobScheduler('cleanup', { every: 3_600_000 }, { name: 'cleanup' });
		await maintenance.upsertJobScheduler(
			'reconcile-timers',
			{ every: 300_000 },
			{ name: 'reconcile-timers' },
		);

		await this.runMaintenance('partitions');
		await this.runMaintenance('reconcile-timers');
		this.relayRunning = true;
		this.relayLoop = this.runRelay();
		this.logger.log('Worker started');
	}

	async onApplicationShutdown(): Promise<void> {
		this.relayRunning = false;
		await this.relayLoop;
	}

	private async runRelay(): Promise<void> {
		while (this.relayRunning) {
			try {
				const published = await this.relay.publishBatch();
				if (published === 0) await sleep(RELAY_IDLE_MS);
			} catch (error) {
				this.logger.error({ err: error }, 'Outbox relay error');
				await sleep(RELAY_IDLE_MS * 4);
			}
		}
	}

	private async runMaintenance(name: string): Promise<unknown> {
		switch (name) {
			case 'partitions':
				return this.maintenance.rotateLocationPingPartitions();
			case 'cleanup':
				return {
					...(await this.maintenance.cleanup()),
					abandonedUploads: await this.files.sweepAbandoned(),
				};
			case 'reconcile-timers':
				return this.timers.reconcileAll();
			default:
				this.logger.warn({ name }, 'Unknown maintenance job');
				return undefined;
		}
	}
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
