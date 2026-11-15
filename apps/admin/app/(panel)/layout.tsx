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
			<aside className="border-b border-surface-line bg-white lg:fixed lg:inset-y-0 lg:flex lg:w-64 lg:flex-col lg:border-b-0 lg:border-r">
				<div className="flex h-16 items-center px-5">
					<Brand />
				</div>
				<div className="px-3 pb-4 lg:flex-1 lg:overflow-y-auto">
					<SidebarNav items={nav} />
				</div>
				<div className="hidden border-t border-surface-line p-4 lg:block">
					<p className="truncate text-sm font-semibold text-ink-strong">{admin.fullName}</p>
					<p className="truncate text-xs text-ink-muted">{admin.email}</p>
					<span className="mt-2 inline-block rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700">
						{ROLE_LABELS[admin.role] ?? admin.role}
					</span>
				</div>
			</aside>

			<div className="min-w-0 lg:pl-64">
				<header className="sticky top-0 z-10 flex h-16 items-center justify-end gap-3 border-b border-surface-line bg-white/90 px-4 backdrop-blur sm:px-6">
					<span className="text-sm text-ink-muted lg:hidden">{admin.email}</span>
					<form action={logoutAction}>
						<button
							type="submit"
							className="inline-flex min-h-touch items-center gap-2 rounded-lg border border-surface-line px-3 text-sm font-semibold text-ink hover:bg-surface-soft">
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
