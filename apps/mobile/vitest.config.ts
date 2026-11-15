import { defineConfig } from 'vitest/config';

// Unit tests for the app's plain logic (translations, validation helpers). Screens are checked
// with the Android bundle build and on a real phone.
export default defineConfig({ test: { include: ['src/**/*.test.ts'] } });
