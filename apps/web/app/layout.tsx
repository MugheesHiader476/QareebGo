import type { Metadata } from 'next';
import { BasketProvider } from '@/components/basket-provider';
import PrelineClient from '@/components/preline-client';
import { Header } from '@/components/header';
import { Footer } from '@/components/footer';
import './globals.css';

export const metadata: Metadata = {
	title: {
		default: 'QareebGo — Your neighborhood, delivered',
		template: '%s | QareebGo',
	},
	description:
		'Discover fresh essentials, neighborhood shops, and everyday favorites with QareebGo, your local marketplace.',
};

export default function RootLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	return (
		<html lang="en" data-scroll-behavior="smooth">
			<body>
				<a href="#main-content" className="skip-link">
					Skip to content
				</a>
				<BasketProvider>
					<Header />
					{children}
					<Footer />
					<PrelineClient />
				</BasketProvider>
			</body>
		</html>
	);
}
