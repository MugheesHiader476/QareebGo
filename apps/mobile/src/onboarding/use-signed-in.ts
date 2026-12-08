/** After a successful sign-up / login / reset: keep the chosen language and enter the app. */
import type { AuthResponse } from '@qareebgo/shared';
import { useQueryClient } from '@tanstack/react-query';
import { getLocales } from 'expo-localization';
import { api, APP_VERSION } from '@/api';
import { useLang } from '@/i18n';
import { useSession } from '@/state/session';

export const deviceInfo = () => ({
	platform: 'android' as const,
	appVersion: APP_VERSION,
	locale: getLocales()[0]?.languageTag,
});

export function useSignedIn() {
	const { lang } = useLang();
	const queryClient = useQueryClient();
	const signedIn = useSession((s) => s.signedIn);
	return async (result: AuthResponse) => {
		// Remember the language the person chose before logging in.
		const user =
			result.user.preferredLang !== lang
				? await api.me.update({ preferredLang: lang })
				: result.user;
		queryClient.setQueryData(['me'], user);
		signedIn(user);
	};
}
