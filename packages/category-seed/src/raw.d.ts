/** Vite/Vitest `?raw` imports (used by tests to read the starter CSV). */
declare module '*.csv?raw' {
	const text: string;
	export default text;
}
