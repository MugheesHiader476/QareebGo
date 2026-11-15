/**
 * Business timers ("cancel if the shop hasn't answered in 5 minutes") as delayed jobs.
 *
 * Redis is not a source of truth (docs/plan/14 §5): if delayed jobs are lost, each feature
 * registers a reconciler that looks at the DATABASE and re-schedules what is missing. The
 * worker runs all reconcilers on start and every 5 minutes. Timer job ids are deterministic
 * (`<timer>.<entityId>.<version>`), so re-scheduling an existing timer is a no-op.
 * (BullMQ forbids `:` in custom job ids, hence the dots.)
 */
import { Injectable, Logger } from '@nestjs/common';
import { QUEUES, QueueService } from '../queue/queue.service.js';

export type TimerJob = {
	timer: string;
	entityId: string;
	version: number;
	data?: Record<string, unknown>;
};
export type TimerHandler = (job: TimerJob) => Promise<void> | void;
/** Returns how many timers it (re)scheduled. */
export type TimerReconciler = () => Promise<number>;

export const timerJobId = (timer: string, entityId: string, version: number) =>
	`${timer}.${entityId}.${version}`;

@Injectable()
export class TimersService {
	private readonly logger = new Logger('Timers');
	private readonly handlers = new Map<string, TimerHandler>();
	private readonly reconcilers = new Map<string, TimerReconciler>();

	constructor(private readonly queues: QueueService) {}

	/** Schedules `timer` to fire at `fireAt`. Idempotent per (timer, entity, version). */
	async schedule(job: TimerJob, fireAt: Date): Promise<void> {
		const delay = Math.max(0, fireAt.getTime() - Date.now());
		await this.queues.add(QUEUES.timers, job.timer, job, {
			delay,
			jobId: timerJobId(job.timer, job.entityId, job.version),
		});
	}

	/** Cancels a scheduled timer (e.g. the shop accepted before the timeout). */
	async cancel(timer: string, entityId: string, version: number): Promise<void> {
		const queued = await this.queues
			.queue(QUEUES.timers)
			.getJob(timerJobId(timer, entityId, version));
		await queued?.remove().catch(() => undefined);
	}

	handle(timer: string, handler: TimerHandler): void {
		this.handlers.set(timer, handler);
	}

	registerReconciler(name: string, reconciler: TimerReconciler): void {
		this.reconcilers.set(name, reconciler);
	}

	/** Called by the timers worker. Unknown timers are logged and dropped. */
	async fire(job: TimerJob): Promise<boolean> {
		const handler = this.handlers.get(job.timer);
		if (!handler) {
			this.logger.warn({ timer: job.timer }, 'No handler for timer');
			return false;
		}
		await handler(job);
		return true;
	}

	/** Re-creates missing timers from database state. */
	async reconcileAll(): Promise<Record<string, number>> {
		const result: Record<string, number> = {};
		for (const [name, reconciler] of this.reconcilers) {
			try {
				result[name] = await reconciler();
			} catch (error) {
				this.logger.error({ err: error, reconciler: name }, 'Timer reconciler failed');
				result[name] = -1;
			}
		}
		return result;
	}
}
