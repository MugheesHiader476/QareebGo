/**
 * Real-time hints (task 3.7; docs/plan/06 §3): Socket.IO namespace `/rt` on the API server.
 *
 *  - Connect with `auth: { token }` (app or staff access token). The server puts the socket in
 *    its own rooms only: `user:{id}`, `shop:{shopId}` (shop owners), `admin:orders` (staff with
 *    orders.view). Nobody can join another room.
 *  - The Redis adapter lets several API servers share rooms; the worker emits through Redis with
 *    the emitter, so events reach phones whichever server they are connected to.
 *  - Events are HINTS: clients refetch over REST, so a missed event never corrupts state.
 */
import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { createAdapter } from '@socket.io/redis-adapter';
import { Emitter } from '@socket.io/redis-emitter';
import type { Server as HttpServer } from 'node:http';
import { decodeJwt } from 'jose';
import { Server, type Socket } from 'socket.io';
import { hasPermission } from '../admin/permissions.js';
import { revokedAdminSessionKey } from '../auth/auth.guard.js';
import { revokedSessionKey } from '../auth/session.service.js';
import { TokenService } from '../auth/token.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';

export const RT_NAMESPACE = '/rt';
export const rooms = {
	user: (id: string) => `user:${id}`,
	shop: (id: string) => `shop:${id}`,
	adminOrders: 'admin:orders',
};

@Injectable()
export class RealtimeService implements OnModuleDestroy {
	private readonly logger = new Logger('Realtime');
	private io: Server | null = null;
	private emitter: Emitter | null = null;
	private subscriber: RedisService['client'] | null = null;
	/** How often an open connection re-checks that its login is still valid (SEC-F10). */
	recheckMs = 60_000;

	constructor(
		private readonly redis: RedisService,
		private readonly tokens: TokenService,
		private readonly prisma: PrismaService,
	) {}

	/** API process only: start the socket server on the HTTP server. */
	attach(http: HttpServer): Server {
		this.subscriber = this.redis.client.duplicate();
		const io = new Server(http, {
			// Only the Android app connects (no browsers), so no CORS origins are allowed.
			cors: { origin: false },
			adapter: createAdapter(this.redis.client, this.subscriber),
			pingInterval: 25_000,
			pingTimeout: 20_000,
		});
		const nsp = io.of(RT_NAMESPACE);
		nsp.use((socket, next) => {
			this.authenticate(socket)
				.then((joined) => (joined ? next() : next(new Error('UNAUTHORIZED'))))
				.catch(() => next(new Error('UNAUTHORIZED')));
		});
		this.io = io;
		return io;
	}

	private async authenticate(socket: Socket): Promise<boolean> {
		const token = (socket.handshake.auth as { token?: unknown } | undefined)?.token;
		if (typeof token !== 'string' || !token) return false;
		try {
			const claims = await this.tokens.verifyApp(token);
			if ((await this.redis.client.exists(revokedSessionKey(claims.sid))) === 1) return false;
			await socket.join(rooms.user(claims.sub));
			const shop = await this.prisma.shop.findUnique({
				where: { ownerUserId: claims.sub },
				select: { id: true },
			});
			if (shop) await socket.join(rooms.shop(shop.id));
			this.expireWithLogin(socket, token, revokedSessionKey(claims.sid));
			return true;
		} catch {
			// Not an app token: maybe a staff token.
		}
		try {
			const claims = await this.tokens.verifyAdmin(token);
			if ((await this.redis.client.exists(revokedAdminSessionKey(claims.sid))) === 1) return false;
			if (hasPermission(claims.role, 'orders.view')) await socket.join(rooms.adminOrders);
			this.expireWithLogin(socket, token, revokedAdminSessionKey(claims.sid));
			return true;
		} catch {
			return false;
		}
	}

	/** Works in the API and in the worker (publishes through Redis). */
	/**
	 * A connection must not outlive its login (SEC-F10): it is closed when the access token expires
	 * and, checked every `recheckMs`, when the session was ended (logout everywhere, password
	 * change, ban, account deletion). The app then refreshes its token and reconnects — or, if the
	 * login really ended, signs out.
	 */
	private expireWithLogin(socket: Socket, token: string, revokedKey: string): void {
		const exp = decodeJwt(token).exp;
		const expiresAt = exp ? exp * 1000 : Date.now();
		const close = () => {
			clearInterval(timer);
			socket.disconnect(true);
		};
		const timer = setInterval(() => {
			if (Date.now() >= expiresAt) return close();
			void this.redis.client
				.exists(revokedKey)
				.then((revoked) => (revoked === 1 ? close() : undefined))
				.catch(() => undefined);
		}, this.recheckMs);
		timer.unref();
		socket.once('disconnect', () => clearInterval(timer));
	}

	emit(to: string[], event: string, payload: Record<string, unknown>): void {
		if (!to.length) return;
		this.emitter ??= new Emitter(this.redis.client).of(RT_NAMESPACE);
		try {
			this.emitter.to(to).emit(event, payload);
		} catch (error) {
			// A hint only: never fail the business action because a live update could not be sent.
			this.logger.warn({ error: (error as Error).name, event }, 'Realtime emit failed');
		}
	}

	async onModuleDestroy(): Promise<void> {
		if (this.io) await new Promise<void>((resolve) => this.io?.close(() => resolve()));
		await this.subscriber?.quit().catch(() => undefined);
	}
}
