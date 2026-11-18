import type { KeywordCandidateView } from '@qareebgo/shared';
import type { Metadata } from 'next';
import {
	buttonClass,
	inputClass,
	PageHeader,
	pkTime,
	secondaryButtonClass,
	selectClass,
} from '@/components/ui';
import { requirePermission, staffApi } from '@/lib/auth';
import { approveCandidateAction, rejectCandidateAction } from '../actions';
import { CatalogTabs } from '../tabs';

export const metadata: Metadata = { title: 'Suggested search words' };

const SOURCES: Record<string, string> = {
	OVERRIDE: 'Shopkeepers chose this category for these words',
	RECATEGORISE: 'Staff moved a product with this name here',
};

/** Urdu script → Urdu; otherwise Roman Urdu (staff can change it). */
const guessLang = (term: string) => (/[\u0600-\u06FF]/.test(term) ? 'ur' : 'roman');

export default async function SuggestionsPage({
	searchParams,
}: {
	searchParams: Promise<{ notice?: string; error?: string }>;
}) {
	const session = await requirePermission('catalog.manage');
	const params = await searchParams;
	const page = await staffApi<{ items: KeywordCandidateView[] }>(
		session,
		'/admin/keyword-candidates?limit=50',
	);

	return (
		<div className="space-y-6">
			<PageHeader
				title="Suggested search words"
				intro="The app learns from shopkeepers: when they pick a different category than suggested, their words appear here. Approve good ones so the next shopkeeper gets the right suggestion."
			/>
			<CatalogTabs active="suggestions" notice={params.notice} error={params.error} />

			<div className="overflow-x-auto rounded-xl border border-surface-line bg-white shadow-card">
				<table className="min-w-full divide-y divide-surface-line text-sm">
					<thead className="bg-surface-soft text-left text-xs font-semibold uppercase tracking-wider text-ink-muted">
						<tr>
							<th scope="col" className="px-4 py-3">
								Words
							</th>
							<th scope="col" className="px-4 py-3">
								For category
							</th>
							<th scope="col" className="px-4 py-3">
								Seen
							</th>
							<th scope="col" className="px-4 py-3">
								Decision
							</th>
						</tr>
					</thead>
					<tbody className="divide-y divide-surface-line">
						{page.items.length === 0 ? (
							<tr>
								<td colSpan={4} className="px-4 py-10 text-center text-ink-muted">
									No new suggestions.
								</td>
							</tr>
						) : (
							page.items.map((c) => (
								<tr key={c.id} className="align-top">
									<td className="px-4 py-3">
										<span className="font-semibold text-ink-strong" dir="auto">
											{c.term}
										</span>
										<span className="block text-xs text-ink-muted">
											{SOURCES[c.source] ?? c.source}
										</span>
									</td>
									<td className="px-4 py-3">
										{c.categoryNameEn}
										<code className="block text-xs text-ink-muted">{c.categoryPath}</code>
									</td>
									<td className="whitespace-nowrap px-4 py-3">
										{c.hits}×
										<span className="block text-xs text-ink-muted">
											{pkTime.format(new Date(c.createdAt))}
										</span>
									</td>
									<td className="px-4 py-3">
										<form action={approveCandidateAction} className="flex flex-wrap gap-2">
											<input type="hidden" name="id" value={c.id} />
											<input
												name="term"
												defaultValue={c.term}
												className={`${inputClass} max-w-48`}
												aria-label="Word to add"
											/>
											<select
												name="lang"
												defaultValue={guessLang(c.term)}
												className={`${selectClass} max-w-32`}
												aria-label="Language">
												<option value="roman">Roman Urdu</option>
												<option value="ur">Urdu</option>
												<option value="en">English</option>
											</select>
											<button type="submit" className={buttonClass}>
												Approve
											</button>
										</form>
										<form action={rejectCandidateAction} className="mt-2">
											<input type="hidden" name="id" value={c.id} />
											<button type="submit" className={secondaryButtonClass}>
												Dismiss
											</button>
										</form>
									</td>
								</tr>
							))
						)}
					</tbody>
				</table>
			</div>
		</div>
	);
}
