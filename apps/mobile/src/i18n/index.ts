/** i18next set-up: Urdu by default (docs/plan/10 §1), English one tap away. */
import { DEFAULT_LANG, isRtl, type Lang } from '@qareebgo/shared';
import i18n, { type TFunction } from 'i18next';
import { initReactI18next, useTranslation } from 'react-i18next';
import { en } from './en';
import { ur } from './ur';

void i18n.use(initReactI18next).init({
	resources: { ur: { translation: ur }, en: { translation: en } },
	lng: DEFAULT_LANG,
	fallbackLng: 'en',
	interpolation: { escapeValue: false }, // React escapes already
	returnNull: false,
});

export { i18n };

/** Current language + right-to-left flag + translate function. */
export function useLang() {
	const { t, i18n: instance } = useTranslation();
	const lang = (instance.language === 'en' ? 'en' : 'ur') as Lang;
	return { t, lang, rtl: isRtl(lang) };
}

/** Friendly message for an API error code, in the current language. */
export function errorMessage(t: TFunction, error: unknown): string {
	const e = error as { code?: string; details?: { attemptsLeft?: number; triesLeft?: number } };
	const key = `errors.${e?.code ?? 'generic'}`;
	const text = t(key, {
		attemptsLeft: e?.details?.attemptsLeft ?? 0,
		triesLeft: e?.details?.triesLeft ?? 0,
	});
	return text === key ? t('errors.generic') : text;
}
