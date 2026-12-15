import { type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AppVersionMiddleware } from './app-version.middleware.js';
import { AuthController, MeController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { AccountDeletionService } from './account-deletion.service.js';
import { AuthService } from './auth.service.js';
import { OrdersModule } from '../orders/orders.module.js';
import { PasswordService } from './password.service.js';
import { PhoneVerificationPolicy } from './phone-verification.js';
import { SessionService } from './session.service.js';
import { TokenService } from './token.service.js';
import { UsersService } from './users.service.js';
import { UsersAdminController } from './users-admin.controller.js';
import { UsersAdminService } from './users-admin.service.js';

@Module({
	// Orders: a suspended or banned shop owner's open orders are cancelled with the ban (D-113).
	imports: [OrdersModule],
	controllers: [AuthController, MeController, UsersAdminController],
	providers: [
		TokenService,
		PasswordService,
		PhoneVerificationPolicy,
		SessionService,
		UsersService,
		AuthService,
		AccountDeletionService,
		UsersAdminService,
		// Every route requires a login unless marked @Public().
		{ provide: APP_GUARD, useClass: AuthGuard },
	],
	exports: [TokenService, SessionService, UsersService],
})
export class AuthModule implements NestModule {
	configure(consumer: MiddlewareConsumer): void {
		consumer.apply(AppVersionMiddleware).forRoutes('*');
	}
}
