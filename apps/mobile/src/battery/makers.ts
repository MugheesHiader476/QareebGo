/**
 * Battery-saver guide (doc 18 §2.5, D-096): which phone maker family this is, so the guide can
 * show that maker's own steps. Many phones in Jhang (Xiaomi, Oppo, Vivo, Infinix…) stop apps in
 * the background, and then shops miss order rings and riders miss job offers.
 */
export const MAKERS = ['xiaomi', 'oppo', 'vivo', 'transsion', 'samsung', 'other'] as const;
export type Maker = (typeof MAKERS)[number];

const FAMILIES: [Maker, RegExp][] = [
	['xiaomi', /xiaomi|redmi|poco/i],
	['oppo', /oppo|realme|oneplus/i],
	['vivo', /vivo|iqoo/i],
	['transsion', /infinix|tecno|itel/i],
	['samsung', /samsung/i],
];

/** From Android's Build.MANUFACTURER / BRAND (React Native's Platform.constants). */
export function makerOf(...names: (string | undefined | null)[]): Maker {
	for (const name of names) {
		if (!name) continue;
		const hit = FAMILIES.find(([, pattern]) => pattern.test(name));
		if (hit) return hit[0];
	}
	return 'other';
}
