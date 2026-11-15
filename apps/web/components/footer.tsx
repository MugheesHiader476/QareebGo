import Link from 'next/link';
import { Brand } from '@/components/brand';

export function Footer() {
	return (
		<footer className="site-footer">
			<div className="page-container">
				<div className="footer-top">
					<div>
						<Brand />
						<p>Your neighborhood. Just a little closer.</p>
					</div>
					<div className="footer-links">
						<Link href="/shop">Explore the market</Link>
						<Link href="/how-it-works">How it works</Link>
					</div>
				</div>
				<div className="footer-bottom">
					<span>
						© {new Date().getFullYear()} QareebGo. Made for the neighborhood.
					</span>
					<span>Demo marketplace · Sample products & prices</span>
				</div>
			</div>
		</footer>
	);
}
