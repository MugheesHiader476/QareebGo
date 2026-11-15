import { Global, Injectable, Module, type OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { type Env } from '../config/env.js';
import { InjectEnv } from '../config/config.module.js';
import { Prisma, PrismaClient } from '../generated/prisma/client.js';

export { Prisma };
/** A Prisma client or an open transaction — repositories accept either. */
export type Db = PrismaClient | Prisma.TransactionClient;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
	constructor(@InjectEnv() env: Env) {
		super({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL }) });
	}

	async onModuleDestroy(): Promise<void> {
		await this.$disconnect();
	}
}

@Global()
@Module({ providers: [PrismaService], exports: [PrismaService] })
export class PrismaModule {}
