/** Buyer ↔ shop chat routes (D-084). */
import { Controller, Get, HttpCode, Module, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { chatMessageBody, chatView } from '@qareebgo/shared';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth-context.js';
import { CurrentUser } from '../auth/decorators.js';
import { ApiContract, ZBody, ZParam } from '../common/zod.js';
import { StorageModule } from '../files/storage.service.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { ChatEventsHandler } from './chat-events.handler.js';
import { ChatService } from './chat.service.js';

const id = () => ZParam('id', z.uuid());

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
}

@Module({
	imports: [StorageModule, NotificationsModule, RealtimeModule],
	controllers: [ChatController],
	providers: [ChatService, ChatEventsHandler],
})
export class ChatModule {}
