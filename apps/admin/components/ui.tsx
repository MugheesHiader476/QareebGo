/** Small shared pieces for panel pages (same look as the dashboard and audit log). */
import { formatPKR, type Paisa } from '@qareebgo/shared';
import Link from 'next/link';

export const inputClass =
	'form-input w-full rounded-xl border-surface-line-strong bg-white px-3 py-2 text-sm focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20';
export const selectClass =
	'form-select w-full rounded-xl border-surface-line-strong bg-white px-3 py-2 text-sm focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20';
export const buttonClass =
	'inline-flex min-h-touch items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-700 disabled:opacity-50';
export const secondaryButtonClass =
	'inline-flex min-h-touch items-center justify-center gap-2 rounded-xl border border-surface-line-strong bg-white px-4 text-sm font-semibold text-ink-strong transition-colors hover:bg-surface-soft disabled:opacity-50';
export const dangerButtonClass =
	'inline-flex min-h-touch items-center justify-center gap-2 rounded-xl bg-status-problem-fg px-4 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50';

export function PageHeader({
	title,
	intro,
	back,
}: {
	title: string;
	intro?: React.ReactNode;
	back?: { href: string; label: string };
}) {
	return (
		<div>
			{back ? (
				<Link
					href={back.href}
					className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline">
					← {back.label}
				</Link>
			) : null}
			<h1 className="mt-1 text-2xl font-bold tracking-tight text-ink-strong sm:text-3xl">
				{title}
			</h1>
			{intro ? <p className="mt-1 max-w-3xl text-ink-muted">{intro}</p> : null}
		</div>
	);
}

export function Card({
	title,
	children,
	className = '',
}: {
	title?: string;
	children: React.ReactNode;
	className?: string;
}) {
	return (
		<section
			className={`rounded-2xl border border-surface-line bg-white p-5 shadow-card ${className}`}>
			{title ? (
				<h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-ink-muted">
					{title}
				</h2>
			) : null}
			{children}
		</section>
	);
}

const TONES = {
	pending: 'bg-status-pending-bg text-status-pending-fg',
	progress: 'bg-status-progress-bg text-status-progress-fg',
	done: 'bg-status-done-bg text-status-done-fg',
	problem: 'bg-status-problem-bg text-status-problem-fg',
	neutral: 'bg-surface-tint text-ink',
} as const;

const STATUS_TONE: Record<string, keyof typeof TONES> = {
	DRAFT: 'neutral',
	SUBMITTED: 'pending',
	UNDER_REVIEW: 'progress',
	NEEDS_INFO: 'pending',
	APPROVED: 'done',
	REJECTED: 'problem',
	ACTIVE: 'done',
	PENDING_REVIEW: 'pending',
	HIDDEN: 'neutral',
	ARCHIVED: 'neutral',
	PENDING: 'pending',
	OPEN: 'pending',
	DISMISSED: 'neutral',
	CHAT_LOCKED: 'problem',
	PLACED: 'pending',
	CONFIRMED: 'progress',
	READY_FOR_PICKUP: 'progress',
	OUT_FOR_DELIVERY: 'progress',
	DELIVERED: 'done',
	COMPLETED: 'done',
	CANCELLED: 'problem',
	DISPUTED: 'problem',
};

export function StatusBadge({ status, tone }: { status: string; tone?: keyof typeof TONES }) {
	return (
		<span
			className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONES[tone ?? STATUS_TONE[status] ?? 'neutral']}`}>
			<span aria-hidden className="size-1.5 rounded-full bg-current" />
			{status.replaceAll('_', ' ').toLowerCase()}
		</span>
	);
}

export function Notice({
	tone = 'problem',
	children,
}: {
	tone?: 'problem' | 'done' | 'pending';
	children: React.ReactNode;
}) {
	return <p className={`rounded-xl px-4 py-3 text-sm ${TONES[tone]}`}>{children}</p>;
}

export const pkTime = new Intl.DateTimeFormat('en-PK', {
	timeZone: 'Asia/Karachi',
	dateStyle: 'medium',
	timeStyle: 'short',
});

export function formatPaisa(paisa: number | null | undefined): string {
	if (paisa === null || paisa === undefined) return '—';
	return formatPKR(paisa as Paisa);
}

export function Tabs({
	items,
	active,
}: {
	items: { href: string; label: string; key: string }[];
	active: string;
}) {
	return (
		<nav className="flex flex-wrap gap-2" aria-label="Sections">
			{items.map((item) => (
				<Link
					key={item.key}
					href={item.href}
					aria-current={item.key === active ? 'page' : undefined}
					className={`rounded-full px-4 py-2 text-sm font-semibold ${
						item.key === active
							? 'bg-brand-600 text-white'
							: 'bg-white text-ink-strong ring-1 ring-surface-line hover:bg-surface-soft'
					}`}>
					{item.label}
				</Link>
			))}
		</nav>
	);
}
