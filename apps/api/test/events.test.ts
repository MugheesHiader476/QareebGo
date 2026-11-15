import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { EventBus } from '../src/events/event-bus.js';
import { OutboxRelay, OutboxService, type PublishedEvent } from '../src/events/outbox.service.js';
import { TimersService, timerJobId } from '../src/events/timers.service.js';
import { QUEUES, QueueService } from '../src/queue/queue.service.js';
import { MaintenanceService } from '../src/worker/maintenance.service.js';
import { createTestApp, type TestApp } from './helpers/app.js';
import { resetDatabase } from './helpers/db.js';

const waitFor = async (check: () => Promise<boolean> | boolean, timeoutMs = 5_000) => {
	const start = Date.now();
	while (!(await check())) {
		if (Date.now() - start > timeoutMs) throw new Error('timed out waiting');
		await new Promise((r) => setTimeout(r, 50));
	}
};

describe('outbox, event bus and timers', () => {
	let t: TestApp;
	let outbox: OutboxService;
	let relay: OutboxRelay;
	let queues: QueueService;
	let timers: TimersService;

	beforeAll(async () => {
		t = await createTestApp();
		outbox = t.app.get(OutboxService);
		relay = t.app.get(OutboxRelay);
		queues = t.app.get(QueueService);
		timers = t.app.get(TimersService);
	});
	afterAll(async () => t.close());
	beforeEach(async () => resetDatabase(t.prisma, t.redis));

	const event = {
		aggregateType: 'user',
		aggregateId: 'u1',
		eventType: 'test.happened',
		payload: { n: 1 },
	};

	it('an event written in a rolled-back transaction is never published', async () => {
		await expect(
			t.prisma.$transaction(async (tx) => {
				await outbox.add(tx, event);
				throw new Error('business rule failed');
			}),
		).rejects.toThrow('business rule failed');
		expect(await outbox.pendingCount()).toBe(0);
		expect(await relay.publishBatch()).toBe(0);
	});

	it('committed events are relayed once and marked published', async () => {
		await t.prisma.$transaction((tx) => outbox.add(tx, event));
		expect(await outbox.pendingCount()).toBe(1);
		expect(await relay.publishBatch()).toBe(1);
		expect(await outbox.pendingCount()).toBe(0);
		expect(await relay.publishBatch()).toBe(0);
		const jobs = await queues
			.queue(QUEUES.events)
			.getJobs(['waiting', 'delayed', 'active', 'completed']);
		expect(jobs).toHaveLength(1);
		expect((jobs[0]?.data as PublishedEvent).payload).toEqual({ n: 1 });
	});

	it('publishing the same outbox row twice still creates only one job', async () => {
		const id = await t.prisma.$transaction((tx) => outbox.add(tx, event));
		await queues.add(QUEUES.events, 'test.happened', { eventId: id }, { jobId: id }); // simulate a crash after publish
		expect(await relay.publishBatch()).toBe(1);
		const jobs = await queues
			.queue(QUEUES.events)
			.getJobs(['waiting', 'delayed', 'active', 'completed']);
		expect(jobs).toHaveLength(1);
	});

	it('events reach their handlers through the queue worker', async () => {
		const bus = t.app.get(EventBus);
		const seen: string[] = [];
		bus.on('test.happened', (e) => {
			seen.push(e.eventId);
		});
		const worker = queues.work(QUEUES.events, (job) => bus.dispatch(job.data as PublishedEvent), 1);
		const id = await t.prisma.$transaction((tx) => outbox.add(tx, event));
		await relay.publishBatch();
		await waitFor(() => seen.length === 1);
		expect(seen).toEqual([id]);
		await worker.close();
	});

	it('timers: same timer scheduled twice is one job; cancel removes it; unknown timers are dropped', async () => {
		const fireAt = new Date(Date.now() + 60_000);
		await timers.schedule({ timer: 'shop-timeout', entityId: 'o1', version: 1 }, fireAt);
		await timers.schedule({ timer: 'shop-timeout', entityId: 'o1', version: 1 }, fireAt);
		const delayed = await queues.queue(QUEUES.timers).getDelayed();
		expect(delayed.map((j) => j.id)).toEqual([timerJobId('shop-timeout', 'o1', 1)]);

		await timers.cancel('shop-timeout', 'o1', 1);
		expect(await queues.queue(QUEUES.timers).getDelayed()).toHaveLength(0);

		let fired = 0;
		timers.handle('shop-timeout', () => {
			fired += 1;
		});
		expect(await timers.fire({ timer: 'shop-timeout', entityId: 'o1', version: 1 })).toBe(true);
		expect(await timers.fire({ timer: 'unknown', entityId: 'x', version: 1 })).toBe(false);
		expect(fired).toBe(1);
	});

	it('timer reconcilers report results and survive failures', async () => {
		timers.registerReconciler('ok', async () => 2);
		timers.registerReconciler('broken', async () => {
			throw new Error('db down');
		});
		const result = await timers.reconcileAll();
		expect(result.ok).toBe(2);
		expect(result.broken).toBe(-1);
	});

	it('maintenance keeps 7 days of GPS partitions ahead and drops ones older than 90 days', async () => {
		const maintenance = new MaintenanceService(t.prisma);
		await t.prisma.$executeRawUnsafe(
			`CREATE TABLE IF NOT EXISTS location_pings_20000101 PARTITION OF location_pings FOR VALUES FROM ('2000-01-01') TO ('2000-01-02')`,
		);
		const { dropped } = await maintenance.rotateLocationPingPartitions();
		expect(dropped).toContain('location_pings_20000101');
		const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
		const parts = await t.prisma.$queryRaw<{ n: number }[]>`
			SELECT count(*)::int AS n FROM pg_class WHERE relname = ${'location_pings_' + today}`;
		expect(parts[0]?.n).toBe(1);
	});

	it('cleanup removes expired short-lived rows only', async () => {
		const maintenance = new MaintenanceService(t.prisma);
		const old = new Date(Date.now() - 2 * 86_400_000);
		await t.prisma.idempotencyKey.createMany({
			data: [
				{
					key: 'old',
					userId: '00000000-0000-7000-8000-000000000001',
					route: 'r',
					requestHash: 'h',
					createdAt: old,
				},
				{
					key: 'new',
					userId: '00000000-0000-7000-8000-000000000001',
					route: 'r',
					requestHash: 'h',
				},
			],
		});
		const removed = await maintenance.cleanup();
		expect(removed.idempotencyKeys).toBe(1);
		expect(await t.prisma.idempotencyKey.count()).toBe(1);
	});
});
