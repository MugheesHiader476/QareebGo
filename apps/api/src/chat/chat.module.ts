/** Buyer ↔ shop chat routes (D-084). */
import { Controller, Get, HttpCode, Module, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
	adminChatReportPage,
	adminChatView,
	chatLockBody,
	chatMessageBody,
	chatReportBody,
	chatView,
	resolveChatReportBody,
} from '@qareebgo/shared';
import { z } from 'zod';
import { AdminModule } from '../admin/admin.module.js';
import { Audit } from '../admin/audit.interceptor.js';
import type { AuthAdmin, AuthedRequest, AuthUser } from '../auth/auth-context.js';
import { AdminOnly, ClientIp, CurrentAdmin, CurrentUser } from '../auth/decorators.js';
import { ApiContract, ZBody, ZParam, ZQuery } from '../common/zod.js';
import { StorageModule } from '../files/storage.service.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { ChatEventsHandler } from './chat-events.handler.js';
import { ChatService } from './chat.service.js';

const id = () => ZParam('id', z.uuid());
const messageId = () => ZParam('messageId', z.uuid());
const chatReportsQuery = z
	.object({ status: z.enum(['OPEN', 'DISMISSED', 'CHAT_LOCKED']).default('OPEN') })
	.strict();

@ApiTags('chat')
@ApiBearerAuth()
@Controller()
class ChatController {
	constructor(private readonly chat: ChatService) {}

	@Get('orders/:id/messages')
	@ApiContract({
		summary: 'Chat with the shop (marks it read)',
		params: { id: 'Order id' },
		response: chatView,
	})
	buyerView(@CurrentUser() user: AuthUser, @id() orderId: string) {
		return this.chat.view(user, orderId, 'BUYER');
	}

	@Post('orders/:id/messages')
	@HttpCode(200)
	@ApiContract({
		summary: 'Write to the shop (text and/or a CHAT photo)',
		params: { id: 'Order id' },
		body: chatMessageBody,
		response: chatView,
		errors: { 409: 'CHAT_CLOSED', 429: 'Too many messages' },
	})
	buyerSend(
		@CurrentUser() user: AuthUser,
		@id() orderId: string,
		@ZBody(chatMessageBody) body: z.output<typeof chatMessageBody>,
	) {
		return this.chat.send(user, orderId, 'BUYER', body);
	}

	@Get('shop/orders/:id/messages')
	@ApiContract({
		summary: 'Chat with the buyer (marks it read)',
		params: { id: 'Order id' },
		response: chatView,
	})
	shopView(@CurrentUser() user: AuthUser, @id() orderId: string) {
		return this.chat.view(user, orderId, 'SHOP');
	}

	@Post('shop/orders/:id/messages')
	@HttpCode(200)
	@ApiContract({
		summary: 'Write to the buyer (text and/or a CHAT photo)',
		params: { id: 'Order id' },
		body: chatMessageBody,
		response: chatView,
		errors: { 409: 'CHAT_CLOSED', 429: 'Too many messages' },
	})
	shopSend(
		@CurrentUser() user: AuthUser,
		@id() orderId: string,
		@ZBody(chatMessageBody) body: z.output<typeof chatMessageBody>,
	) {
		return this.chat.send(user, orderId, 'SHOP', body);
	}

	@Post('orders/:id/messages/:messageId/report')
	@HttpCode(200)
	@ApiContract({
		summary: "Report the shop's message (abuse, spam, scam) — QareebGo reviews it",
		params: { id: 'Order id', messageId: 'Message id' },
		body: chatReportBody,
		response: chatView,
		errors: { 422: 'CANNOT_REPORT_OWN' },
	})
	buyerReport(
		@CurrentUser() user: AuthUser,
		@id() orderId: string,
		@messageId() msg: string,
		@ZBody(chatReportBody) body: z.output<typeof chatReportBody>,
	) {
		return this.chat.report(user, orderId, 'BUYER', msg, body);
	}

	@Post('shop/orders/:id/messages/:messageId/report')
	@HttpCode(200)
	@ApiContract({
		summary: "Report the buyer's message (abuse, spam, scam) — QareebGo reviews it",
		params: { id: 'Order id', messageId: 'Message id' },
		body: chatReportBody,
		response: chatView,
		errors: { 422: 'CANNOT_REPORT_OWN' },
	})
	shopReport(
		@CurrentUser() user: AuthUser,
		@id() orderId: string,
		@messageId() msg: string,
		@ZBody(chatReportBody) body: z.output<typeof chatReportBody>,
	) {
		return this.chat.report(user, orderId, 'SHOP', msg, body);
	}
}

@ApiTags('admin-support')
@ApiBearerAuth()
@Controller('admin')
class AdminChatController {
	constructor(private readonly chat: ChatService) {}

	@Get('orders/:id/messages')
	@AdminOnly('tickets.manage')
	@ApiContract({
		summary: 'Read an order chat (every view is audited)',
		params: { id: 'Order id' },
		response: adminChatView,
	})
	view(
		@CurrentAdmin() admin: AuthAdmin,
		@id() orderId: string,
		@ClientIp() ip: string,
		@Req() req: AuthedRequest,
	) {
		return this.chat.adminView(admin, orderId, { ip, ...(req.id ? { requestId: req.id } : {}) });
	}

	@Get('chat-reports')
	@AdminOnly('tickets.manage')
	@ApiContract({
		summary: 'Reported chat messages (open first)',
		query: chatReportsQuery,
		response: adminChatReportPage,
	})
	reports(
		@CurrentAdmin() admin: AuthAdmin,
		@ZQuery(chatReportsQuery) q: z.output<typeof chatReportsQuery>,
	) {
		return this.chat.adminReports(admin, q.status);
	}

	@Post('chat-reports/:id/resolve')
	@HttpCode(200)
	@AdminOnly('tickets.manage')
	@Audit('chat.report.resolve', 'order_message_report')
	@ApiContract({
		summary: 'Dismiss a report, or lock the order chat (read-only)',
		params: { id: 'Report id' },
		body: resolveChatReportBody,
		errors: { 409: 'REPORT_DECIDED' },
	})
	resolve(
		@CurrentAdmin() admin: AuthAdmin,
		@id() reportId: string,
		@ZBody(resolveChatReportBody) body: z.output<typeof resolveChatReportBody>,
	) {
		return this.chat.resolve(admin, reportId, body.action);
	}

	@Post('orders/:id/chat-lock')
	@HttpCode(200)
	@AdminOnly('tickets.manage')
	@Audit('chat.lock', 'order')
	@ApiContract({
		summary: 'Lock or unlock an order chat',
		params: { id: 'Order id' },
		body: chatLockBody,
	})
	lock(
		@CurrentAdmin() admin: AuthAdmin,
		@id() orderId: string,
		@ZBody(chatLockBody) body: z.output<typeof chatLockBody>,
	) {
		return this.chat.setLock(admin, orderId, body.locked);
	}
}

@Module({
	imports: [StorageModule, NotificationsModule, RealtimeModule, AdminModule],
	controllers: [ChatController, AdminChatController],
	providers: [ChatService, ChatEventsHandler],
})
export class ChatModule {}
