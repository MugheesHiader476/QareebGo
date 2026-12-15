/**
 * Email behind one interface (D-117): `console` (records and logs a count only) or `smtp` via
 * nodemailer. Outside production the env check allows only the local mail catcher (Mailpit), so
 * development and tests can never reach a real mail server. Addresses and text are never logged.
 */
import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';
import type { Env } from '../config/env.js';

export type MailMessage = { to: string[]; subject: string; text: string };

export abstract class MailProvider {
	abstract send(message: MailMessage): Promise<void>;
}

@Injectable()
export class ConsoleMailProvider extends MailProvider {
	private readonly logger = new Logger('Mail');
	readonly sent: MailMessage[] = [];

	async send(message: MailMessage): Promise<void> {
		this.sent.push(message);
		this.logger.log({ recipients: message.to.length }, 'Mail (console)');
	}
}

export class SmtpMailProvider extends MailProvider implements OnModuleDestroy {
	private readonly logger = new Logger('Mail');
	private readonly transport: Transporter;

	constructor(private readonly env: Env) {
		super();
		this.transport = nodemailer.createTransport({
			url: env.SMTP_URL,
			connectionTimeout: 10_000,
			greetingTimeout: 10_000,
			socketTimeout: 20_000,
		});
	}

	async send(message: MailMessage): Promise<void> {
		await this.transport.sendMail({
			from: this.env.MAIL_FROM,
			to: message.to,
			subject: message.subject,
			text: message.text,
		});
		this.logger.log({ recipients: message.to.length }, 'Mail sent');
	}

	onModuleDestroy(): void {
		this.transport.close();
	}
}

/** Factory used by the alerts module: the provider the environment asks for. */
export function mailProviderFor(env: Env, consoleMail: ConsoleMailProvider): MailProvider {
	return env.MAIL_PROVIDER === 'smtp' ? new SmtpMailProvider(env) : consoleMail;
}
