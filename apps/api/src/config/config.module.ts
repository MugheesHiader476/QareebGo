import { Global, Inject, Module } from '@nestjs/common';
import { parseEnv, type Env } from './env.js';

export const ENV = Symbol('ENV');

/** Injects the validated environment: `constructor(@InjectEnv() private readonly env: Env)`. */
export const InjectEnv = () => Inject(ENV);

@Global()
@Module({
	providers: [{ provide: ENV, useFactory: (): Env => parseEnv() }],
	exports: [ENV],
})
export class ConfigModule {}
