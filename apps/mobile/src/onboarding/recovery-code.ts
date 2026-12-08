/**
 * Holds a just-issued recovery code IN MEMORY ONLY until the "save your recovery code" screen shows
 * it (never in route params, storage or logs). Reading it clears it, so it is shown once.
 */
let pending: string | null = null;

export const holdRecoveryCode = (code: string | undefined) => {
	pending = code ?? null;
};

export const takeRecoveryCode = (): string | null => {
	const code = pending;
	pending = null;
	return code;
};
