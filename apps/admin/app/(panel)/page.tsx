import type { Metadata } from 'next';
import Link from 'next/link';
import { Icon } from '@/components/icons';
import { requireSession } from '@/lib/auth';
import { ROLE_LABELS, visibleNav } from '@/lib/nav';

export const metadata: Metadata = { title: 'Dashboard' };

async function serverStatus(): Promise<{ ok: boolean; database?: boolean; redis?: boolean }> {
	try {
		const root = (process.env.API_BASE_URL ?? '').replace(/\/v1\/?$/, '');
		const res = await fetch(`${root}/health/ready`, { cache: 'no-store' });
		const body = (await res.json()) as {
			database?: boolean;
			redis?: boolean;
			error?: { details?: { database: boolean; redis: boolean } };
		};
		return { ok: res.ok, ...(body.error?.details ?? body) };
	} catch {
		return { ok: false };
	}
}

export default async function DashboardPage({
	searchParams,
}: {
	searchParams: Promise<{ denied?: string }>;
}) {
	const [{ admin }, status, { denied }] = await Promise.all([
		requireSession(),
		serverStatus(),
		searchParams,
	]);
	const sections = visibleNav(admin.permissions).filter((item) => item.href !== '/');
	const firstName = admin.fullName.split(' ')[0];

	return (
		<div className="space-y-8">
			{denied ? (
				<p
					className="rounded-lg bg-status-problem-bg px-4 py-3 text-sm text-status-problem-fg"
					role="alert">
					Your role cannot open that page.
				</p>
			) : null}

			<div>
				<h1 className="text-3xl font-bold text-ink-strong">Assalam-o-Alaikum, {firstName}</h1>
				<p className="mt-1 text-ink-muted">
					You are signed in as{' '}
					<strong className="text-ink">{ROLE_LABELS[admin.role] ?? admin.role}</strong>. These are
					the sections your role can use.
				</p>
			</div>

			<section
				aria-labelledby="status"
				className="rounded-xl border border-surface-line bg-white p-5 shadow-card">
				<h2 id="status" className="text-sm font-semibold uppercase tracking-wider text-ink-muted">
					System status
				</h2>
				<div className="mt-3 flex flex-wrap gap-3">
					<StatusPill label="API server" ok={status.ok} />
					<StatusPill label="Database" ok={Boolean(status.database)} />
					<StatusPill label="Redis" ok={Boolean(status.redis)} />
				</div>
			</section>

			<section aria-labelledby="sections">
				<h2
					id="sections"
					className="mb-3 text-sm font-semibold uppercase tracking-wider text-ink-muted">
					Your sections
				</h2>
				<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
					{sections.map((item) => (
						<Link
							key={item.href}
							href={item.href}
							className="group rounded-xl border border-surface-line bg-white p-5 shadow-card transition hover:border-brand-300">
							<div className="flex items-center justify-between">
								<span className="flex size-10 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
									<Icon name={item.icon} />
								</span>
								{item.milestone ? (
									<span className="rounded-full bg-status-pending-bg px-2.5 py-0.5 text-xs font-semibold text-status-pending-fg">
										Coming in {item.milestone}
									</span>
								) : (
									<span className="rounded-full bg-status-done-bg px-2.5 py-0.5 text-xs font-semibold text-status-done-fg">
										Available
									</span>
								)}
							</div>
							<p className="mt-4 font-semibold text-ink-strong group-hover:text-brand-700">
								{item.label}
							</p>
						</Link>
					))}
				</div>
			</section>
		</div>
	);
}

function StatusPill({ label, ok }: { label: string; ok: boolean }) {
	return (
		<span
			className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm font-semibold ${
				ok ? 'bg-status-done-bg text-status-done-fg' : 'bg-status-problem-bg text-status-problem-fg'
			}`}>
			<span
				className={`size-2 rounded-full ${ok ? 'bg-status-done-fg' : 'bg-status-problem-fg'}`}
				aria-hidden="true"
			/>
			{label}: {ok ? 'OK' : 'Down'}
		</span>
	);
}
