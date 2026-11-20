/** Bundled images: Metro turns `import x from './a.png'` into a numeric asset id. */
declare module '*.png' {
	const assetId: number;
	export default assetId;
}

/** Bundled sounds (the new-order ring). */
declare module '*.wav' {
	const assetId: number;
	export default assetId;
}
