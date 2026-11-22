/** One legal page: English first, then the same text in Urdu (right-to-left). */
import { SITE } from '@/lib/site';

export function LegalPage({
	title,
	titleUr,
	en,
	ur,
}: {
	title: string;
	titleUr: string;
	en: React.ReactNode;
	ur: React.ReactNode;
}) {
	return (
		<article>
			<h1>{title}</h1>
			<p className="text-sm text-muted">Last updated: {SITE.lastUpdated}</p>
			<section lang="en">{en}</section>
			<hr className="my-10 border-line" />
			<section lang="ur" dir="rtl" className="urdu">
				<h1>{titleUr}</h1>
				{ur}
			</section>
		</article>
	);
}
