/**
 * QareebGo public pages (task 6.4). QareebGo is an Android app only (D-023): this site only has
 * the pages Google Play requires — privacy policy, terms, account deletion, support — and a
 * "Get it on Google Play" page. No shopping here.
 */
import type { Metadata } from 'next';
import Link from 'next/link';
import './globals.css';

export const metadata: Metadata = {
	title: { default: 'QareebGo', template: '%s | QareebGo' },
	description: 'QareebGo — order from shops in your district. Android app.',
	robots: { index: true, follow: true },
};

const NAV = [
	['/', 'Get the app'],
	['/privacy', 'Privacy'],
	['/terms', 'Terms'],
	['/delete-account', 'Delete account'],
	['/support', 'Support'],
] as const;

export default function RootLayout({ children }: { children: React.ReactNode }) {
	return (
		<html lang="en">
			<body>
				<header className="border-b border-line">
					<nav className="mx-auto flex max-w-3xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-4">
						<Link href="/" className="flex items-center gap-2 font-bold text-ink">
							{/* eslint-disable-next-line @next/next/no-img-element -- tiny static logo */}
							<img src="/brand/qareebgo-symbol.svg" alt="" width={28} height={28} />
							QareebGo
						</Link>
						{NAV.slice(1).map(([href, label]) => (
							<Link key={href} href={href} className="text-sm text-muted hover:text-brand">
								{label}
							</Link>
						))}
					</nav>
				</header>
				<main id="main-content" className="mx-auto max-w-3xl px-4 py-8">
					{children}
				</main>
				<footer className="border-t border-line py-6 text-center text-xs text-muted">
					© QareebGo · Android app ·{' '}
					{NAV.map(([href, label], i) => (
						<span key={href}>
							{i ? ' · ' : ''}
							<Link href={href} className="hover:text-brand">
								{label}
							</Link>
						</span>
					))}
				</footer>
			</body>
		</html>
	);
}
