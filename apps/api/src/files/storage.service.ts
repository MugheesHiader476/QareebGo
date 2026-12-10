/**
 * S3-compatible storage (RustFS locally, Cloudflare R2 in production).
 * Two clients: one for the server's own requests, one that signs links for phones
 * (S3_PUBLIC_ENDPOINT — reachable from the phone, e.g. the computer's Wi-Fi IP in development).
 */
import { Global, Injectable, Module } from '@nestjs/common';
import {
	DeleteObjectCommand,
	GetObjectCommand,
	HeadObjectCommand,
	PutObjectCommand,
	S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { InjectEnv } from '../config/config.module.js';
import type { Env } from '../config/env.js';

export type BucketKind = 'public' | 'private';

@Injectable()
export class StorageService {
	private readonly internal: S3Client;
	private readonly signer: S3Client;

	constructor(@InjectEnv() private readonly env: Env) {
		const base = {
			region: env.S3_REGION,
			forcePathStyle: env.S3_FORCE_PATH_STYLE,
			credentials: { accessKeyId: env.S3_ACCESS_KEY, secretAccessKey: env.S3_SECRET_KEY },
		};
		this.internal = new S3Client({ ...base, endpoint: env.S3_ENDPOINT });
		this.signer = new S3Client({ ...base, endpoint: env.S3_PUBLIC_ENDPOINT ?? env.S3_ENDPOINT });
	}

	bucket(kind: BucketKind): string {
		return kind === 'public' ? this.env.S3_PUBLIC_BUCKET : this.env.S3_PRIVATE_BUCKET;
	}

	/**
	 * Link a phone uses to upload one file. Content-Type and Content-Length are SIGNED (SEC-F02): the
	 * presigner leaves content-type unsigned by default, and without a signed length one link could
	 * store any number of bytes. Storage now refuses a body that is not exactly the declared size.
	 */
	presignPut(
		kind: BucketKind,
		key: string,
		contentType: string,
		contentLength: number,
		expiresIn = 300,
	): Promise<string> {
		return getSignedUrl(
			this.signer,
			new PutObjectCommand({
				Bucket: this.bucket(kind),
				Key: key,
				ContentType: contentType,
				ContentLength: contentLength,
			}),
			{ expiresIn, signableHeaders: new Set(['content-type', 'content-length']) },
		);
	}

	/** Short-lived download link for a PRIVATE object (KYC, proofs). */
	presignGet(key: string, expiresIn = 60): Promise<string> {
		return getSignedUrl(
			this.signer,
			new GetObjectCommand({
				Bucket: this.bucket('private'),
				Key: key,
				ResponseCacheControl: 'no-store',
			}),
			{ expiresIn },
		);
	}

	/** Permanent URL for a PUBLIC object (product photos, served through the CDN in production). */
	publicUrl(key: string): string {
		return `${this.env.PUBLIC_ASSET_BASE_URL.replace(/\/$/, '')}/${key}`;
	}

	async head(
		kind: BucketKind,
		key: string,
	): Promise<{ size: number; contentType?: string } | null> {
		try {
			const res = await this.internal.send(
				new HeadObjectCommand({ Bucket: this.bucket(kind), Key: key }),
			);
			return { size: res.ContentLength ?? 0, contentType: res.ContentType };
		} catch (error) {
			if ((error as { name?: string }).name === 'NotFound') return null;
			if ((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404)
				return null;
			throw error;
		}
	}

	async get(kind: BucketKind, key: string): Promise<Buffer> {
		const res = await this.internal.send(
			new GetObjectCommand({ Bucket: this.bucket(kind), Key: key }),
		);
		return Buffer.from(
			await (
				res.Body as { transformToByteArray: () => Promise<Uint8Array> }
			).transformToByteArray(),
		);
	}

	async put(
		kind: BucketKind,
		key: string,
		body: Buffer,
		contentType: string,
		cacheControl?: string,
	): Promise<void> {
		await this.internal.send(
			new PutObjectCommand({
				Bucket: this.bucket(kind),
				Key: key,
				Body: body,
				ContentType: contentType,
				CacheControl: cacheControl,
			}),
		);
	}

	async delete(kind: BucketKind, key: string): Promise<void> {
		await this.internal
			.send(new DeleteObjectCommand({ Bucket: this.bucket(kind), Key: key }))
			.catch(() => undefined);
	}
}

@Global()
@Module({ providers: [StorageService], exports: [StorageService] })
export class StorageModule {}
