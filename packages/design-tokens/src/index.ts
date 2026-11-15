import { toNativeShadows, toNativewindTheme, toTailwindThemeCss } from './outputs';
import { tokens } from './tokens';

export * from './tokens';
export * from './outputs';
export * from './contrast';

/** Ready-made outputs from the current tokens. */
export const nativewindTheme = toNativewindTheme(tokens);
export const nativeShadows = toNativeShadows(tokens);
export const tailwindThemeCss = toTailwindThemeCss(tokens);
