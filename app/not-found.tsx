import Link from 'next/link';
import { Icon } from '@/components/icons';

export default function NotFound() {
	return (
		<main id="main-content" className="page-container not-found">
			<span className="section-kicker">A LITTLE OFF THE BEATEN PATH</span>
			<h1>Let’s head back to the neighborhood.</h1>
			<p>We couldn’t find that page, but there’s plenty to explore.</p>
			<Link href="/" className="button-primary">
				Back to QareebGo
				<Icon name="arrow" />
			</Link>
		</main>
	);
}
