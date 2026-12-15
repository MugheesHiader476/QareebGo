/** Every HTTP route of the running app, read from Nest metadata (new routes are covered automatically). */
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { ModulesContainer, Reflector } from '@nestjs/core';
import { ADMIN_PERMISSIONS } from '../../src/auth/decorators.js';
import { IS_PUBLIC } from '../../src/auth/public.decorator.js';
import type { AdminPermission } from '../../src/admin/permissions.js';
import { API_PREFIX } from '../../src/bootstrap.js';
import type { TestApp } from './app.js';

export type Route = {
	method: string;
	path: string;
	auth: 'public' | 'user' | 'admin';
	/** Staff permissions the route needs (admin routes only). */
	perms: AdminPermission[];
};

export function discoverRoutes(t: TestApp): Route[] {
	const reflector = t.app.get(Reflector);
	const routes: Route[] = [];
	for (const w of [...t.app.get(ModulesContainer).values()].flatMap((mod) => [
		...mod.controllers.values(),
	])) {
		const cls = w.metatype as (new (...a: unknown[]) => unknown) | undefined;
		if (!cls) continue;
		const base = [Reflect.getMetadata(PATH_METADATA, cls)].flat()[0] ?? '';
		for (const name of Object.getOwnPropertyNames(cls.prototype)) {
			const h = (cls.prototype as Record<string, unknown>)[name];
			if (typeof h !== 'function' || Reflect.getMetadata(METHOD_METADATA, h) === undefined)
				continue;
			const method = String(RequestMethod[Reflect.getMetadata(METHOD_METADATA, h) as number]);
			for (const p of [Reflect.getMetadata(PATH_METADATA, h) ?? ''].flat()) {
				const bare = ['', base, p].join('/').replace(/\/+/g, '/').replace(/\/$/, '');
				if (bare.startsWith('/health')) continue;
				const targets = [h, cls] as unknown as Parameters<Reflector['getAllAndOverride']>[1];
				const perms = reflector.getAllAndOverride<AdminPermission[] | undefined>(
					ADMIN_PERMISSIONS,
					targets,
				);
				const auth = reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)
					? 'public'
					: perms
						? 'admin'
						: 'user';
				routes.push({ method, path: `/${API_PREFIX}${bare}`, auth, perms: perms ?? [] });
			}
		}
	}
	return routes;
}
