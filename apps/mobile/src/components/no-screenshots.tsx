/**
 * While this is on screen, Android blocks screenshots and blanks the app in "recent apps"
 * (FLAG_SECURE — docs/plan/13 §2 Mobile). Render it only next to secrets (recovery and reset codes, delivery,
 * pickup and return codes, KYC photos), so the rest of the app can still be screenshotted.
 */
import { usePreventScreenCapture } from 'expo-screen-capture';

export function NoScreenshots({ tag }: { tag: string }) {
	usePreventScreenCapture(tag);
	return null;
}
