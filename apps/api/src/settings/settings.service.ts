/**
 * Reads `app_settings` (admin-editable timers, limits, tiers) with a short in-memory cache.
 * Falls back to DEFAULT_APP_SETTINGS if a key was never seeded.
 */
import { Global, Injectable, Module } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { type AppSettingKey, DEFAULT_APP_SETTINGS } from './defaults.js';

const CACHE_MS = 30_000;

type SettingValue<K extends AppSettingKey> = (typeof DEFAULT_APP_SETTINGS)[K];

@Injectable()
export class SettingsService {
	private readonly cache = new Map<string, { value: unknown; at: number }>();

	constructor(private readonly prisma: PrismaService) {}

	async get<K extends AppSettingKey>(key: K): Promise<SettingValue<K>> {
		const cached = this.cache.get(key);
		if (cached && Date.now() - cached.at < CACHE_MS) return cached.value as SettingValue<K>;
		const row = await this.prisma.appSetting.findUnique({ where: { key } });
		// Merge so a newly added default field still has a value on an older stored setting.
		const value = {
			...DEFAULT_APP_SETTINGS[key],
			...((row?.value as object) ?? {}),
		} as SettingValue<K>;
		this.cache.set(key, { value, at: Date.now() });
		return value;
	}

	/** Tests and admin edits call this so changes apply immediately. */
	clearCache(): void {
		this.cache.clear();
	}
}

@Global()
@Module({ providers: [SettingsService], exports: [SettingsService] })
export class SettingsModule {}
