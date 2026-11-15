import { Global, Module } from '@nestjs/common';
import { EventBus } from './event-bus.js';
import { OutboxRelay, OutboxService } from './outbox.service.js';
import { TimersService } from './timers.service.js';

@Global()
@Module({
	providers: [OutboxService, OutboxRelay, EventBus, TimersService],
	exports: [OutboxService, OutboxRelay, EventBus, TimersService],
})
export class EventsModule {}
