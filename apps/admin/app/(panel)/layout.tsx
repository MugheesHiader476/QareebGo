import { Brand } from '@/components/brand';
import { Icon } from '@/components/icons';
import { SidebarNav } from '@/components/sidebar';
import { requireSession } from '@/lib/auth';
import { ROLE_LABELS, visibleNav } from '@/lib/nav';
import { logoutAction } from '../actions';

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
	const { admin } = await requireSession();
	const nav = visibleNav(admin.permissions);

	return (
		<div className="min-h-screen">
			<aside className="bg-ink-strong lg:fixed lg:inset-y-0 lg:flex lg:w-64 lg:flex-col">
				<div className="flex h-16 items-center px-5">
					<Brand dark />
				</div>
				<div className="px-3 pb-4 lg:flex-1 lg:overflow-y-auto">
					<SidebarNav items={nav} />
				</div>
				<div className="hidden items-center gap-3 border-t border-white/10 p-4 lg:flex">
					<span
						aria-hidden
						className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-600 text-sm font-bold text-white">
						{initials(admin.fullName)}
					</span>
					<div className="min-w-0">
						<p className="truncate text-sm font-semibold text-white">{admin.fullName}</p>
						<p className="truncate text-xs text-white/60">
							{ROLE_LABELS[admin.role] ?? admin.role}
						</p>
					</div>
				</div>
			</aside>

			<div className="min-w-0 lg:pl-64">
				<header className="sticky top-0 z-10 flex h-16 items-center justify-end gap-3 border-b border-surface-line bg-white/90 px-4 backdrop-blur sm:px-6">
					<span className="hidden text-sm text-ink-muted sm:inline">{admin.email}</span>
					<form action={logoutAction}>
						<button
							type="submit"
							className="inline-flex min-h-touch items-center gap-2 rounded-xl border border-surface-line-strong px-3 text-sm font-semibold text-ink hover:bg-surface-soft">
							<Icon name="logout" className="size-4" />
							Log out
						</button>
					</form>
				</header>
				<main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">{children}</main>
			</div>
		</div>
	);
}

function initials(name: string | null | undefined): string {
	const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
	return (parts[0]?.[0] ?? '?').toUpperCase() + (parts[1]?.[0] ?? '').toUpperCase();
}
