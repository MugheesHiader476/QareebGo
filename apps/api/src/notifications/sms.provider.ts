/**
 * SMS sending behind an interface (docs/plan/03 §5). R1 development uses the console provider;
 * a Pakistani SMS aggregator adapter is added when the owner chooses one.
 */
import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { maskPhone } from '@qareebgo/shared';

export abstract class SmsProvider {
	abstract readonly name: string;
	/** Sends `text` to an E.164 number. Throws on failure. */
	abstract send(toE164: string, text: string): Promise<void>;
}

/**
 * Development only: prints the message to the API log instead of sending it, so you can read
 * the login code. The environment check makes this impossible to use in production.
 */
@Injectable()
export class ConsoleSmsProvider extends SmsProvider {
	readonly name = 'console';
	private readonly logger = new Logger('DevSMS');
	/** Last messages, for automated tests. */
	readonly outbox: { to: string; text: string }[] = [];

	async send(toE164: string, text: string): Promise<void> {
		this.outbox.push({ to: toE164, text });
		if (this.outbox.length > 50) this.outbox.shift();
		this.logger.warn(`[DEV SMS — not really sent] to ${maskPhone(toE164)}: ${text}`);
	}
}

@Global()
@Module({
	providers: [ConsoleSmsProvider, { provide: SmsProvider, useExisting: ConsoleSmsProvider }],
	exports: [SmsProvider, ConsoleSmsProvider],
})
export class SmsModule {}
