/**
 * Staff view of private photos sent with money and complaints (payment screenshots, complaint
 * photos). Like KYC photos (D-048): never a storage link — a watermarked copy (staff email + time),
 * and every view is written to the audit log.
 */
import { Injectable } from '@nestjs/common';
import { AuditService } from '../admin/audit.service.js';
import type { AuthAdmin } from '../auth/auth-context.js';
import { AppError } from '../common/app-error.js';
import { StorageService } from '../files/storage.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { watermark } from '../shops/verification-admin.service.js';

@Injectable()
export class PrivateImagesService {
	constructor(
		private readonly prisma: PrismaService,
		private readonly storage: StorageService,
		private readonly audit: AuditService,
	) {}

	private scope(admin: AuthAdmin) {
		return admin.districtIds.length ? { districtId: { in: admin.districtIds } } : {};
	}

	async billProof(admin: AuthAdmin, billId: string, meta: { ip?: string; requestId?: string }) {
		const bill = await this.prisma.shopBill.findFirst({
			where: { id: billId, shop: this.scope(admin) },
			select: { id: true, payProofFileId: true },
		});
		if (!bill?.payProofFileId) throw AppError.notFound('PHOTO_NOT_FOUND');
		return this.render(admin, bill.payProofFileId, 'bill.proof.view', 'shop_bill', bill.id, meta);
	}

	async ticketPhoto(
		admin: AuthAdmin,
		ticketId: string,
		messageId: string,
		meta: { ip?: string; requestId?: string },
	) {
		const msg = await this.prisma.ticketMessage.findFirst({
			where: {
				id: messageId,
				ticketId,
				ticket: admin.districtIds.length ? { order: this.scope(admin) } : {},
			},
			select: { id: true, attachmentFileId: true },
		});
		if (!msg?.attachmentFileId) throw AppError.notFound('PHOTO_NOT_FOUND');
		return this.render(admin, msg.attachmentFileId, 'ticket.photo.view', 'ticket', ticketId, meta);
	}

	private async render(
		admin: AuthAdmin,
		fileId: string,
		action: string,
		entityType: string,
		entityId: string,
		meta: { ip?: string; requestId?: string },
	): Promise<Buffer> {
		const file = await this.prisma.file.findUnique({ where: { id: fileId } });
		if (!file || file.status !== 'READY' || file.bucket !== 'private')
			throw AppError.notFound('PHOTO_NOT_FOUND');
		const staff = await this.prisma.adminUser.findUniqueOrThrow({
			where: { id: admin.id },
			select: { email: true },
		});
		const image = await watermark(
			await this.storage.get('private', file.key),
			`QareebGo · ${staff.email} · ${new Date().toISOString().slice(0, 16)}Z`,
		);
		await this.audit.record({
			actorType: 'ADMIN',
			actorId: admin.id,
			action,
			entityType,
			entityId,
			after: { fileId },
			ip: meta.ip ?? null,
			requestId: meta.requestId ?? null,
		});
		return image;
	}
}
