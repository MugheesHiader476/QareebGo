'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import type { HSOverlay } from 'preline/non-auto';

export default function PrelineClient() {
	const pathname = usePathname();

	useEffect(() => {
		let cancelled = false;
		let drawer: HSOverlay | null = null;

		// The non-auto entry is loaded only in the browser, after hydration.
		import('preline/non-auto').then(({ HSStaticMethods, HSOverlay }) => {
			if (cancelled) return;
			HSStaticMethods.cleanCollection();
			HSStaticMethods.autoInit();
			const instance = HSOverlay.getInstance('#basket-drawer', true) as {
				element: HSOverlay;
			} | null;
			drawer = instance?.element ?? null;
		});

		return () => {
			cancelled = true;
			// An open overlay appends its backdrop to <body> and locks scrolling.
			// Close it synchronously before dropping route registries, then destroy
			// its listeners so browser back/forward cannot leave a stale backdrop.
			if (drawer) {
				void drawer.close(true);
				drawer.destroy();
			}
		};
	}, [pathname]);

	return null;
}
