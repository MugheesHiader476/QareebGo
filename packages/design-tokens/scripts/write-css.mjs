// Writes dist/theme.css (Tailwind v4 @theme) from the built tokens. Runs after tsup in `build`.
import { writeFileSync } from 'node:fs';
import { tailwindThemeCss } from '../dist/index.js';

const target = new URL('../dist/theme.css', import.meta.url);
writeFileSync(target, tailwindThemeCss);
console.log(`theme.css written (${tailwindThemeCss.split('\n').length} lines)`);
