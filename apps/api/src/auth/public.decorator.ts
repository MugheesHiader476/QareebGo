import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC = 'qareebgo:isPublic';

/** Marks a route (or controller) as reachable without a login token. Everything else needs one. */
export const Public = () => SetMetadata(IS_PUBLIC, true);
