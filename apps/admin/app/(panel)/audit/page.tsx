import type { AuditLogPage } from '@qareebgo/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { requirePermission, staffApi } from '@/lib/auth';

export const metadata: Metadata = { title: 'Audit log' };

const fmt = new Intl.DateTimeFormat('en-PK', {
	timeZone: 'Asia/Karachi',
	dateStyle: 'medium',
	timeStyle: 'medium',
});

type Search = { action?: string; entityType?: string; cursor?: string };

export default async function AuditPage({ searchParams }: { searchParams: Promise<Search> }) {
	const session = await requirePermission('audit.view');
	const params = await searchParams;
	const query = new URLSearchParams({ limit: '25' });
	if (params.action) query.set('action', params.action.slice(0, 100));
	if (params.entityType) query.set('entityType', params.entityType.slice(0, 50));
	if (params.cursor) query.set('cursor', params.cursor.slice(0, 200));
	const page = await staffApi<AuditLogPage>(session, `/admin/audit-logs?${query}`);

	const olderHref = page.nextCursor
		? `/audit?${new URLSearchParams({ ...stripEmpty(params), cursor: page.nextCursor })}`
		: null;

	return (
		<div className="space-y-6">
			<div>
				<h1 className="text-3xl font-bold text-ink-strong">Audit log</h1>
				<p className="mt-1 text-ink-muted">
					Every staff login and change is recorded here and cannot be edited or deleted. Times are
					Pakistan time.
				</p>
			</div>

			<form
				className="flex flex-wrap items-end gap-3 rounded-xl border border-surface-line bg-white p-4 shadow-card"
				role="search">
				<label className="text-sm">
					<span className="mb-1 block font-semibold text-ink-strong">Action starts with</span>
					<input
						name="action"
						defaultValue={params.action}
						placeholder="e.g. admin.login"
						className="form-input rounded-lg border-surface-line-strong px-3 py-2 text-sm focus:border-brand-600 focus:ring-brand-600"
					/>
				</label>
				<label className="text-sm">
					<span className="mb-1 block font-semibold text-ink-strong">Entity type</span>
					<input
						name="entityType"
						defaultValue={params.entityType}
						placeholder="e.g. admin_user"
						className="form-input rounded-lg border-surface-line-strong px-3 py-2 text-sm focus:border-brand-600 focus:ring-brand-600"
					/>
				</label>
				<button
					type="submit"
					className="min-h-touch rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700">
					Filter
				</button>
				{params.action || params.entityType || params.cursor ? (
					<Link
						href="/audit"
						className="min-h-touch content-center px-2 text-sm font-semibold text-brand-600 hover:underline">
						Clear
					</Link>
				) : null}
			</form>

			<div className="overflow-x-auto rounded-xl border border-surface-line bg-white shadow-card">
				<table className="min-w-full divide-y divide-surface-line text-sm">
					<thead className="bg-surface-soft text-left text-xs font-semibold uppercase tracking-wider text-ink-muted">
						<tr>
							<th scope="col" className="px-4 py-3">
								When
							</th>
							<th scope="col" className="px-4 py-3">
								Who
							</th>
							<th scope="col" className="px-4 py-3">
								Action
							</th>
							<th scope="col" className="px-4 py-3">
								Entity
							</th>
							<th scope="col" className="px-4 py-3">
								IP
							</th>
							<th scope="col" className="px-4 py-3">
								Details
							</th>
						</tr>
					</thead>
					<tbody className="divide-y divide-surface-line">
						{page.items.length === 0 ? (
							<tr>
								<td colSpan={6} className="px-4 py-10 text-center text-ink-muted">
									No entries match.
								</td>
							</tr>
						) : (
							page.items.map((item) => (
								<tr key={item.id} className="align-top">
									<td className="whitespace-nowrap px-4 py-3 text-ink">
										{fmt.format(new Date(item.createdAt))}
									</td>
									<td className="px-4 py-3">
										<span className="block font-medium text-ink-strong">
											{item.actorLabel ?? item.actorType}
										</span>
										<span className="text-xs text-ink-muted">{item.actorType}</span>
									</td>
									<td className="px-4 py-3">
										<code className="rounded bg-surface-tint px-1.5 py-0.5 font-mono text-xs text-ink-strong">
											{item.action}
										</code>
									</td>
									<td className="px-4 py-3 text-ink">
										{item.entityType ?? '—'}
										{item.entityId ? (
											<span className="block max-w-40 truncate font-mono text-xs text-ink-muted">
												{item.entityId}
											</span>
										) : null}
									</td>
									<td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-ink-muted">
										{item.ip ?? '—'}
									</td>
									<td className="px-4 py-3">
										{item.before || item.after ? (
											<details>
												<summary className="cursor-pointer text-brand-600">View</summary>
												<pre className="mt-2 max-w-md overflow-auto rounded bg-surface-soft p-2 text-xs text-ink">
													{JSON.stringify({ before: item.before, after: item.after }, null, 2)}
												</pre>
											</details>
										) : (
											<span className="text-ink-muted">—</span>
										)}
									</td>
								</tr>
							))
						)}
					</tbody>
				</table>
			</div>

			<div className="flex justify-between">
				{params.cursor ? (
					<Link
						href={`/audit?${new URLSearchParams(stripEmpty({ action: params.action, entityType: params.entityType }))}`}
						className="font-semibold text-brand-600 hover:underline">
						← Newest
					</Link>
				) : (
					<span />
				)}
				{olderHref ? (
					<Link href={olderHref} className="font-semibold text-brand-600 hover:underline">
						Older →
					</Link>
				) : null}
			</div>
		</div>
	);
}

function stripEmpty(values: Record<string, string | undefined>): Record<string, string> {
	return Object.fromEntries(
		Object.entries(values).filter(([k, v]) => v && k !== 'cursor'),
	) as Record<string, string>;
}
