/**
 * Upload lifecycle (docs/plan/05 §4.3, 13 §2).
 *
 *   createUpload  → File row (PENDING_UPLOAD) + signed PUT link to PRIVATE "incoming/<id>"
 *   complete      → size check, queue processing (images worker)
 *   processUpload → check + clean (image-processing.ts) → final location → READY / REJECTED
 *   view          → owner only; public URL or a 60-second private link
 *
 * Raw uploads never reach the public bucket: only cleaned copies are published.
 */
import { Injectable, Logger } from '@nestjs/common';
import {
	MAX_UPLOAD_BYTES,
	type FilePurpose,
	type FileView,
	type UploadUrlBody,
	type UploadUrlResponse,
} from '@qareebgo/shared';
import { v7 as uuidv7 } from 'uuid';
import type { AuthUser } from '../auth/auth-context.js';
import { foundOr404 } from '../auth/ownership.js';
import { AppError } from '../common/app-error.js';
import { RateLimitService } from '../common/rate-limit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { QUEUES, QueueService } from '../queue/queue.service.js';
import { InvalidImageError, processImage } from './image-processing.js';
import { StorageService } from './storage.service.js';

const UPLOAD_LINK_SECONDS = 300;
const incomingKey = (fileId: string) => `incoming/${fileId}`;
/** Photos whose GPS we keep (privately) to verify places: shop KYC, delivery proofs. */
const READ_GPS: ReadonlySet<FilePurpose> = new Set(['KYC', 'PROOF']);

/** An upload link lives 5 minutes; anything still pending after an hour was abandoned. */
export const ABANDONED_UPLOAD_MS = 3_600_000;
const WAITING_JOB_STATES = new Set([
	'waiting',
	'active',
	'delayed',
	'prioritized',
	'waiting-children',
]);

@Injectable()
export class FilesService {
	private readonly logger = new Logger('Files');

	constructor(
		private readonly prisma: PrismaService,
		private readonly storage: StorageService,
		private readonly queues: QueueService,
		private readonly rateLimit: RateLimitService,
	) {}

	async createUpload(user: AuthUser, body: UploadUrlBody): Promise<UploadUrlResponse> {
		await this.rateLimit.consume(`upload:${user.id}`, 60, 3600);
		const id = uuidv7();
		const key = incomingKey(id);
		await this.prisma.file.create({
			data: {
				id,
				bucket: 'private',
				key,
				mime: body.mime,
				sizeBytes: body.sizeBytes,
				ownerUserId: user.id,
				purpose: body.purpose,
				status: 'PENDING_UPLOAD',
			},
		});
		const url = await this.storage.presignPut(
			'private',
			key,
			body.mime,
			body.sizeBytes,
			UPLOAD_LINK_SECONDS,
		);
		return {
			fileId: id,
			url,
			method: 'PUT',
			headers: { 'Content-Type': body.mime },
			expiresInSec: UPLOAD_LINK_SECONDS,
		};
	}

	async complete(user: AuthUser, fileId: string): Promise<FileView> {
		const file = foundOr404(
			await this.prisma.file.findFirst({ where: { id: fileId, ownerUserId: user.id } }),
			'FILE_NOT_FOUND',
		);
		if (file.status !== 'PENDING_UPLOAD') return this.toView(file);

		const head = await this.storage.head('private', incomingKey(file.id));
		if (!head)
			throw AppError.unprocessable('UPLOAD_MISSING', 'The photo did not arrive. Please try again.');
		if (head.size > MAX_UPLOAD_BYTES[file.purpose]) {
			await this.reject(file.id, 'The photo is too large.');
			throw AppError.unprocessable(
				'UPLOAD_TOO_LARGE',
				'This photo is too large. Please take it again.',
			);
		}
		await this.queues.add(
			QUEUES.images,
			'process-upload',
			{ fileId: file.id },
			{ jobId: `upload.${file.id}` },
		);
		return this.toView(file);
	}

	/** Worker: check, clean and publish one upload. Safe to run twice. */
	async processUpload(fileId: string): Promise<'READY' | 'REJECTED' | 'SKIPPED'> {
		const file = await this.prisma.file.findUnique({ where: { id: fileId } });
		if (!file || file.status !== 'PENDING_UPLOAD') return 'SKIPPED';
		const source = incomingKey(file.id);
		const raw = await this.storage.get('private', source);

		try {
			const isProduct = file.purpose === 'PRODUCT_IMAGE';
			const result = await processImage(
				raw,
				isProduct ? 'product' : 'document',
				READ_GPS.has(file.purpose),
			);
			let key: string;
			let variants: Record<string, string> | null = null;
			if (isProduct) {
				variants = {};
				for (const output of result.outputs) {
					const outKey = `products/${file.id}/${output.name}.webp`;
					await this.storage.put(
						'public',
						outKey,
						output.body,
						output.contentType,
						'public, max-age=31536000, immutable',
					);
					variants[output.name] = outKey;
				}
				key = variants.full as string;
			} else {
				const output = result.outputs[0];
				if (!output) throw new InvalidImageError('Nothing to store');
				key = `${file.purpose.toLowerCase()}/${file.id}.jpg`;
				await this.storage.put('private', key, output.body, output.contentType, 'no-store');
			}
			await this.prisma.file.update({
				where: { id: file.id },
				data: {
					status: 'READY',
					bucket: isProduct ? 'public' : 'private',
					key,
					mime: isProduct ? 'image/webp' : 'image/jpeg',
					sizeBytes: raw.length,
					sha256: result.sha256,
					width: result.width,
					height: result.height,
					variants: variants ?? undefined,
					capturedLat: result.gps?.lat,
					capturedLng: result.gps?.lng,
					capturedAt: result.gps?.takenAt ?? undefined,
				},
			});
			await this.storage.delete('private', source);
			return 'READY';
		} catch (error) {
			if (!(error instanceof InvalidImageError)) throw error; // infrastructure problem → job retries
			await this.reject(file.id, error.message);
			return 'REJECTED';
		}
	}

	/**
	 * Worker (hourly): uploads never completed within an hour are marked REJECTED and their incoming
	 * bytes deleted, so abandoned links cannot pile up objects in the private bucket (SEC-F02).
	 */
	async sweepAbandoned(now = new Date(), batch = 500): Promise<number> {
		const stale = await this.prisma.file.findMany({
			where: {
				status: 'PENDING_UPLOAD',
				createdAt: { lt: new Date(now.getTime() - ABANDONED_UPLOAD_MS) },
			},
			select: { id: true },
			take: batch,
		});
		const images = this.queues.queue(QUEUES.images);
		let swept = 0;
		for (const f of stale) {
			// Completed uploads wait in the image queue; a slow or stopped worker must not lose them.
			const state = await images.getJobState(`upload.${f.id}`);
			if (WAITING_JOB_STATES.has(state)) continue;
			await this.reject(f.id, 'Upload was not completed.');
			swept += 1;
		}
		return swept;
	}

	async view(user: AuthUser, fileId: string): Promise<FileView> {
		const file = foundOr404(
			await this.prisma.file.findFirst({ where: { id: fileId, ownerUserId: user.id } }),
			'FILE_NOT_FOUND',
		);
		return this.toView(file);
	}

	private async reject(fileId: string, reason: string): Promise<void> {
		await this.prisma.file.update({
			where: { id: fileId },
			data: { status: 'REJECTED', rejectReason: reason },
		});
		await this.storage.delete('private', incomingKey(fileId));
	}

	private async toView(file: {
		id: string;
		purpose: FilePurpose;
		status: 'PENDING_UPLOAD' | 'READY' | 'REJECTED';
		bucket: 'public' | 'private';
		key: string;
		variants: unknown;
		width: number | null;
		height: number | null;
		rejectReason: string | null;
	}): Promise<FileView> {
		let url: string | null = null;
		let variants: Record<string, string> | null = null;
		if (file.status === 'READY') {
			if (file.bucket === 'public') {
				url = this.storage.publicUrl(file.key);
				variants = Object.fromEntries(
					Object.entries((file.variants as Record<string, string>) ?? {}).map(([k, v]) => [
						k,
						this.storage.publicUrl(v),
					]),
				);
			} else {
				url = await this.storage.presignGet(file.key, 60);
			}
		}
		return {
			id: file.id,
			purpose: file.purpose,
			status: file.status,
			url,
			variants,
			width: file.width,
			height: file.height,
			rejectReason: file.rejectReason,
		};
	}
}
