/** Placeholder for sections arriving in later milestones (shown only to roles allowed to use them). */
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Icon } from '@/components/icons';
import { requirePermission } from '@/lib/auth';
import { NAV } from '@/lib/nav';

const find = (section: string) => NAV.find((item) => item.milestone && item.href === `/${section}`);

export async function generateMetadata({
	params,
}: {
	params: Promise<{ section: string }>;
}): Promise<Metadata> {
	return { title: find((await params).section)?.label ?? 'Not found' };
}

export default async function ComingSoon({ params }: { params: Promise<{ section: string }> }) {
	const item = find((await params).section);
	if (!item?.permission) notFound();
	await requirePermission(item.permission);

	return (
		<div className="mx-auto max-w-xl rounded-xl border border-surface-line bg-white p-8 text-center shadow-card">
			<span className="mx-auto flex size-12 items-center justify-center rounded-full bg-brand-50 text-brand-700">
				<Icon name={item.icon} className="size-6" />
			</span>
			<h1 className="mt-4 text-2xl font-bold text-ink-strong">{item.label}</h1>
			<p className="mt-2 text-ink-muted">
				{item.milestone?.startsWith('M') ? (
					<>
						This section is built in milestone{' '}
						<strong className="text-ink">{item.milestone}</strong> of the roadmap.
					</>
				) : (
					'This section is not scheduled in the roadmap yet.'
				)}
			</p>
			<Link
				href="/"
				className="mt-6 inline-flex items-center gap-2 font-semibold text-brand-600 hover:underline">
				Back to dashboard <Icon name="arrow" className="size-4" />
			</Link>
		</div>
	);
}
