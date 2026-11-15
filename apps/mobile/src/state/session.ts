/**
 * App-wide session state.
 *  - Login tokens live ONLY in expo-secure-store (Android Keystore) — never in plain storage
 *    (docs/plan/13 §2 Mobile).
 *  - Language and current mode are ordinary preferences (AsyncStorage).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { AuthTokens, Lang, MeResponse } from '@qareebgo/shared';
import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';
import { i18n } from '@/i18n';

export type Mode = 'buyer' | 'shop' | 'rider';

const TOKENS_KEY = 'qg.tokens';
const PREFS_KEY = 'qg.prefs';

type Prefs = { lang: Lang | null; mode: Mode; addressSkipped: boolean };

type SessionState = {
	ready: boolean;
	loggedIn: boolean;
	user: MeResponse | null;
	prefs: Prefs;
	hydrate: () => Promise<void>;
	setLang: (lang: Lang) => Promise<void>;
	setMode: (mode: Mode) => Promise<void>;
	skipAddress: () => Promise<void>;
	setUser: (user: MeResponse | null) => void;
	signedIn: (user: MeResponse) => void;
	signedOut: () => Promise<void>;
};

const DEFAULT_PREFS: Prefs = { lang: null, mode: 'buyer', addressSkipped: false };

export const tokenStore = {
	async get(): Promise<AuthTokens | null> {
		const raw = await SecureStore.getItemAsync(TOKENS_KEY);
		return raw ? (JSON.parse(raw) as AuthTokens) : null;
	},
	async set(tokens: AuthTokens): Promise<void> {
		await SecureStore.setItemAsync(TOKENS_KEY, JSON.stringify(tokens));
	},
	async clear(): Promise<void> {
		await SecureStore.deleteItemAsync(TOKENS_KEY);
	},
};

async function savePrefs(prefs: Prefs) {
	await AsyncStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
}

export const useSession = create<SessionState>((set, get) => ({
	ready: false,
	loggedIn: false,
	user: null,
	prefs: DEFAULT_PREFS,

	async hydrate() {
		const [rawPrefs, tokens] = await Promise.all([
			AsyncStorage.getItem(PREFS_KEY),
			tokenStore.get(),
		]);
		const prefs = {
			...DEFAULT_PREFS,
			...(rawPrefs ? (JSON.parse(rawPrefs) as Partial<Prefs>) : {}),
		};
		if (prefs.lang) await i18n.changeLanguage(prefs.lang);
		set({ prefs, loggedIn: Boolean(tokens), ready: true });
	},

	async setLang(lang) {
		const prefs = { ...get().prefs, lang };
		await i18n.changeLanguage(lang);
		set({ prefs });
		await savePrefs(prefs);
	},

	async setMode(mode) {
		const prefs = { ...get().prefs, mode };
		set({ prefs });
		await savePrefs(prefs);
	},

	async skipAddress() {
		const prefs = { ...get().prefs, addressSkipped: true };
		set({ prefs });
		await savePrefs(prefs);
	},

	setUser: (user) => set({ user }),
	signedIn: (user) => set({ user, loggedIn: true }),

	async signedOut() {
		await tokenStore.clear();
		const prefs = { ...get().prefs, mode: 'buyer' as Mode, addressSkipped: false };
		set({ user: null, loggedIn: false, prefs });
		await savePrefs(prefs);
	},
}));
