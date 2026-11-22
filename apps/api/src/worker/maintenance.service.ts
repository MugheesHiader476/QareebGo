/** Housekeeping jobs run by the worker (docs/plan/04 §6 retention, 14 §5 timers). */
import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

export const LOCATION_PING_RETENTION_DAYS = 90;

@Injectable()
export class MaintenanceService {
	private readonly logger = new Logger('Maintenance');

	constructor(private readonly prisma: PrismaService) {}

	/** Creates the next 7 daily partitions for rider GPS pings and drops ones older than 90 days. */
	async rotateLocationPingPartitions(now = new Date()): Promise<{ dropped: string[] }> {
		await this.prisma.$executeRaw`SELECT create_location_ping_partitions(7)`;
		const cutoff = new Date(now.getTime() - LOCATION_PING_RETENTION_DAYS * 86_400_000);
		const cutoffName = `location_pings_${cutoff.toISOString().slice(0, 10).replace(/-/g, '')}`;
		const parts = await this.prisma.$queryRaw<{ name: string }[]>`
			SELECT c.relname AS name FROM pg_inherits i
			JOIN pg_class c ON c.oid = i.inhrelid
			WHERE i.inhparent = 'location_pings'::regclass AND c.relname ~ '^location_pings_[0-9]{8}$'`;
		const dropped: string[] = [];
		for (const { name } of parts) {
			if (name < cutoffName) {
				// Identifiers cannot be bound as parameters. The name comes from the catalogue and is
				// re-checked against the strict pattern right here, so nothing else can reach the SQL.
				if (!/^location_pings_[0-9]{8}$/.test(name)) continue;
				// eslint-disable-next-line no-restricted-properties -- vetted identifier, see above
				await this.prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS "${name}"`);
				dropped.push(name);
			}
		}
		if (dropped.length) this.logger.log({ dropped }, 'Dropped old location ping partitions');
		return { dropped };
	}

	/** Deletes rows that are only useful for a short time. */
	async cleanup(now = new Date()): Promise<Record<string, number>> {
		const day = 86_400_000;
		const [idempotency, outbox, suggestions] = await this.prisma.$transaction([
			this.prisma.idempotencyKey.deleteMany({
				where: { createdAt: { lt: new Date(now.getTime() - day) } },
			}),
			this.prisma.outboxEvent.deleteMany({
				where: { publishedAt: { lt: new Date(now.getTime() - 7 * day) } },
			}),
			this.prisma.categorySuggestionCache.deleteMany({
				where: { createdAt: { lt: new Date(now.getTime() - 90 * day) } },
			}),
		]);
		return {
			idempotencyKeys: idempotency.count,
			outboxEvents: outbox.count,
			suggestionCache: suggestions.count,
		};
	}
}
