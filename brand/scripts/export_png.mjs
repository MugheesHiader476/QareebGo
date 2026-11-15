// Export PNG versions of the QareebGo logo for stores, the mobile app and the web.
// Usage (from qareebgo/):
//   npm i --no-save @resvg/resvg-js   (until the monorepo adds it as a dev dependency)
//   node brand/scripts/export_png.mjs
import { Resvg } from '@resvg/resvg-js';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const brandDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(brandDir, 'png');
mkdirSync(outDir, { recursive: true });

const read = (name) => readFileSync(join(brandDir, name), 'utf8');

// Place an SVG inside a square canvas with padding (fraction of the canvas per side).
const padded = (svg, padding, background) => {
	const size = 1000;
	const inset = size * padding;
	const inner = svg.replace(
		'<svg ',
		`<svg x="${inset}" y="${inset}" width="${size - 2 * inset}" height="${size - 2 * inset}" `,
	);
	const bg = background ? `<rect width="${size}" height="${size}" fill="${background}"/>` : '';
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}">${bg}${inner}</svg>`;
};

const render = (svg, width, file, background) => {
	const png = new Resvg(svg, {
		fitTo: { mode: 'width', value: width },
		background,
	}).render();
	writeFileSync(join(outDir, file), png.asPng());
	console.log(`${file}  ${png.width}x${png.height}`);
};

const symbol = read('qareebgo-symbol.svg');

// Logos
render(read('qareebgo-logo-stacked.svg'), 1200, 'qareebgo-logo-stacked.png');
render(read('qareebgo-logo-stacked.svg'), 1200, 'qareebgo-logo-stacked-white.png', '#ffffff');
render(read('qareebgo-logo-horizontal.svg'), 1200, 'qareebgo-logo-horizontal.png');
render(symbol, 512, 'qareebgo-symbol-512.png');

// Google Play store listing icon: 512x512, opaque, full-bleed square (Play rounds corners).
render(padded(symbol, 0.12, '#ffffff'), 512, 'play-store-icon-512.png');
// Expo / launcher icon (legacy, opaque).
render(padded(symbol, 0.12, '#ffffff'), 1024, 'app-icon-1024.png');
// Android adaptive icon foreground: transparent, artwork inside the central safe zone (~61 %).
render(padded(symbol, 0.22), 1024, 'android-adaptive-foreground-1024.png');
// Monochrome themed icon (Android 13+): single-colour shapes, white parts become holes.
render(
	padded(
		symbol
			.replaceAll(/fill="#FFFFFF"/gi, 'fill="none"')
			.replaceAll(/#(16921B|222F2C)/gi, '#000000'),
		0.22,
	),
	1024,
	'android-adaptive-monochrome-1024.png',
);
// Splash screen image (Expo splash uses a centred image on the background colour).
render(padded(symbol, 0.3), 1024, 'splash-icon-1024.png');
