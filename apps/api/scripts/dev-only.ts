/**
 * Guard for DEVELOPMENT-ONLY scripts that create accounts with a known password (owner check 9):
 * they refuse to run unless NODE_ENV is not production AND the database is on this computer.
 * A production DATABASE_URL (any non-local host) is refused even when NODE_ENV is unset.
 */
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '[::1]'];

export function assertLocalDevDatabase(url = process.env.DATABASE_URL): string {
	if (process.env.NODE_ENV === 'production') {
		console.error('Refusing to run: this script is for development only.');
		process.exit(1);
	}
	let host = '';
	try {
		host = new URL(url ?? '').hostname;
	} catch {
		/* handled below */
	}
	if (!LOCAL_HOSTS.includes(host)) {
		console.error('Refusing to run: DATABASE_URL must point at a database on this computer.');
		process.exit(1);
	}
	return url as string;
}
