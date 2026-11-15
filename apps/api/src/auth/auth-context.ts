/** Who is calling — attached to the request by AuthGuard. */
import type { Capability, Role } from '@qareebgo/shared';

export type AuthUser = {
	kind: 'user';
	id: string;
	sessionId: string;
	deviceId: string | null;
	roles: Role[];
	capabilities: Capability[];
};

export type AuthAdmin = {
	kind: 'admin';
	id: string;
	sessionId: string;
	role: import('../generated/prisma/enums.js').AdminRole;
	districtIds: string[];
};

export type AuthedRequest = {
	user?: AuthUser;
	admin?: AuthAdmin;
	ip?: string;
	id?: string;
	headers: Record<string, string | string[] | undefined>;
};
