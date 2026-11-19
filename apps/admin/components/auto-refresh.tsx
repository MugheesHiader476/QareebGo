'use client';
/**
 * Re-renders the page every few seconds so the orders board stays live (D-058: the admin panel
 * polls instead of opening a socket, because the browser never holds API tokens).
 */
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

export function AutoRefresh({ seconds = 10 }: { seconds?: number }) {
	const router = useRouter();
	useEffect(() => {
		const timer = setInterval(() => {
			if (document.visibilityState === 'visible') router.refresh();
		}, seconds * 1000);
		return () => clearInterval(timer);
	}, [router, seconds]);
	return null;
}
