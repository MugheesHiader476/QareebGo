import { Module } from '@nestjs/common';
import { CoreModule } from './core.module.js';
import { FEATURE_MODULES } from './features.js';

@Module({ imports: [CoreModule, ...FEATURE_MODULES] })
export class AppModule {}
