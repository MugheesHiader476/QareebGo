/**
 * Account outside the tabs — for shop owners and riders whose application is still being
 * checked (they have no tabs yet, but must reach permissions, log out and delete — D-082).
 */
import { router } from 'expo-router';
import { AccountScreen } from '@/components/mode';
import { useSession } from '@/state/session';

export default function StandaloneAccount() {
	const mode = useSession((s) => s.prefs.mode);
	return (
		<AccountScreen
			mode={mode}
			onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
		/>
	);
}
