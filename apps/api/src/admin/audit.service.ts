/**
 * Audit trail (docs/plan/05 §3, 11 Audit): every staff write, every staff login, and every
 * KYC document view is recorded. The table is append-only at database level (trigger).
 */
import { Injectable } from '@nestjs/common';
import type { AuditLogItem, AuditLogPage, AuditLogQuery } from '@qareebgo/shared';
import { type Db, PrismaService } from '../prisma/prisma.service.js';

export type AuditEntry = {
	actorType: 'ADMIN' | 'USER' | 'SYSTEM';
	actorId?: string | null;
	action: string;
	entityType?: string | null;
	entityId?: string | null;
	before?: unknown;
	after?: unknown;
	ip?: string | null;
	requestId?: string | null;
};

/** Never store secrets in the audit log, even by accident. */
const SECRET_KEYS = /password|token|secret|otp|code|cnic/i;
export function scrub(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(scrub);
	if (value && typeof value === 'object') {
		return Object.fromEntries(
			Object.entries(value as Record<string, unknown>).map(([k, v]) => [
				k,
				SECRET_KEYS.test(k) ? '[redacted]' : scrub(v),
			]),
		);
	}
	return value;
}

const encodeCursor = (createdAt: Date, id: string) =>
	Buffer.from(`${createdAt.toISOString()}|${id}`).toString('base64url');
function decodeCursor(cursor: string): { createdAt: Date; id: string } | null {
	const [iso, id] = Buffer.from(cursor, 'base64url').toString().split('|');
	const createdAt = new Date(iso ?? '');
	return id && !Number.isNaN(createdAt.getTime()) ? { createdAt, id } : null;
}

@Injectable()
export class AuditService {
	constructor(private readonly prisma: PrismaService) {}

	async record(entry: AuditEntry, db: Db = this.prisma): Promise<void> {
		await db.auditLog.create({
			data: {
				actorType: entry.actorType,
				actorId: entry.actorId ?? null,
				action: entry.action,
				entityType: entry.entityType ?? null,
				entityId: entry.entityId ?? null,
				before: entry.before === undefined ? undefined : (scrub(entry.before) as object),
				after: entry.after === undefined ? undefined : (scrub(entry.after) as object),
				ip: entry.ip?.slice(0, 64) ?? null,
				requestId: entry.requestId ?? null,
			},
		});
	}

	/** Newest first, cursor-paginated. */
	async list(query: AuditLogQuery & { limit: number }): Promise<AuditLogPage> {
		const after = query.cursor ? decodeCursor(query.cursor) : null;
		const rows = await this.prisma.auditLog.findMany({
			where: {
				entityType: query.entityType,
				entityId: query.entityId,
				actorId: query.actorId,
				action: query.action ? { startsWith: query.action } : undefined,
				...(after
					? {
							OR: [
								{ createdAt: { lt: after.createdAt } },
								{ createdAt: after.createdAt, id: { lt: after.id } },
							],
						}
					: {}),
			},
			orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
			take: query.limit + 1,
		});
		const page = rows.slice(0, query.limit);
		const adminIds = [
			...new Set(
				page.filter((r) => r.actorType === 'ADMIN' && r.actorId).map((r) => r.actorId as string),
			),
		];
		const admins = adminIds.length
			? await this.prisma.adminUser.findMany({
					where: { id: { in: adminIds } },
					select: { id: true, email: true },
				})
			: [];
		const emailById = new Map(admins.map((a) => [a.id, a.email]));
		const items: AuditLogItem[] = page.map((r) => ({
			id: r.id,
			createdAt: r.createdAt.toISOString(),
			actorType: r.actorType,
			actorId: r.actorId,
			actorLabel: r.actorId ? (emailById.get(r.actorId) ?? null) : null,
			action: r.action,
			entityType: r.entityType,
			entityId: r.entityId,
			before: r.before,
			after: r.after,
			ip: r.ip,
			requestId: r.requestId,
		}));
		const last = page.at(-1);
		return {
			items,
			nextCursor: rows.length > query.limit && last ? encodeCursor(last.createdAt, last.id) : null,
		};
	}
}
