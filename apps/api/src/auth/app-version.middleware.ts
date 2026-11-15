/**
 * Forced update (docs/plan/06 §1 Versioning): the Android app sends `X-App-Version: 0.3.1`.
 * If it is older than `app.minVersion.android`, the API answers 426 UPGRADE_REQUIRED and the app
 * shows the "Please update QareebGo" screen. Requests without the header (admin panel, tools) pass.
 */
import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { SettingsService } from '../settings/settings.service.js';

/** Compares dotted numeric versions: -1, 0 or 1. Non-numeric parts count as 0. */
export function compareVersions(a: string, b: string): number {
	const pa = a.split('.').map((p) => Number.parseInt(p, 10) || 0);
	const pb = b.split('.').map((p) => Number.parseInt(p, 10) || 0);
	for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
		const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
		if (diff !== 0) return diff > 0 ? 1 : -1;
	}
	return 0;
}

@Injectable()
export class AppVersionMiddleware implements NestMiddleware {
	constructor(private readonly settings: SettingsService) {}

	async use(req: Request, res: Response, next: NextFunction): Promise<void> {
		const version = req.header('x-app-version');
		if (!version || !/^\d+(\.\d+){0,3}$/.test(version)) return next();
		const { android: minVersion } = await this.settings.get('app.minVersion');
		if (compareVersions(version, minVersion) < 0) {
			res.status(426).json({
				error: {
					code: 'UPGRADE_REQUIRED',
					message: 'Please update QareebGo from the Play Store to continue.',
					details: { minVersion },
					requestId: (req as Request & { id?: string }).id,
				},
			});
			return;
		}
		next();
	}
}
