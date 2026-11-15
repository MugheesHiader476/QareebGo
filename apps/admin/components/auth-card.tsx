import { Brand } from './brand';
import { Icon } from './icons';

/** Centered card used by both login steps. */
export function AuthCard({
	title,
	subtitle,
	notice,
	children,
}: {
	title: string;
	subtitle: string;
	notice?: string | null;
	children: React.ReactNode;
}) {
	return (
		<main className="flex min-h-screen items-center justify-center px-4 py-10">
			<div className="w-full max-w-md">
				<div className="mb-6 flex justify-center">
					<Brand subtitle="Staff admin" />
				</div>
				<div className="rounded-xl border border-surface-line bg-white p-6 shadow-card sm:p-8">
					<h1 className="text-2xl font-bold text-ink-strong">{title}</h1>
					<p className="mt-1 text-sm text-ink-muted">{subtitle}</p>
					{notice ? (
						<p
							className="mt-4 rounded-md bg-status-pending-bg px-3 py-2 text-sm text-status-pending-fg"
							role="status">
							{notice}
						</p>
					) : null}
					<div className="mt-6">{children}</div>
				</div>
				<p className="mt-6 flex items-center justify-center gap-1.5 text-xs text-ink-muted">
					<Icon name="lock" className="size-3.5" />
					Staff only. Every action is recorded.
				</p>
			</div>
		</main>
	);
}

export function FieldError({ message }: { message?: string }) {
	if (!message) return null;
	return (
		<p
			className="rounded-md bg-status-problem-bg px-3 py-2 text-sm text-status-problem-fg"
			role="alert">
			{message}
		</p>
	);
}

export const inputClass =
	'form-input block w-full rounded-lg border-surface-line-strong px-4 py-3 text-base text-ink-strong placeholder:text-ink-subtle focus:border-brand-600 focus:ring-brand-600';

export const buttonClass =
	'inline-flex w-full min-h-touch-primary items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 text-base font-semibold text-white hover:bg-brand-700 focus-visible:outline-brand-700 disabled:opacity-60';
