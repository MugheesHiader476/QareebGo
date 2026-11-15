'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { NavItem } from '@/lib/nav';
import { Icon } from './icons';

export function SidebarNav({ items }: { items: NavItem[] }) {
	const pathname = usePathname();
	return (
		<nav aria-label="Main" className="space-y-1">
			{items.map((item) => {
				const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
				return (
					<Link
						key={item.href}
						href={item.href}
						aria-current={active ? 'page' : undefined}
						className={`flex min-h-touch items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors ${
							active
								? 'bg-brand-50 text-brand-700'
								: 'text-ink hover:bg-surface-soft hover:text-ink-strong'
						}`}>
						<Icon name={item.icon} />
						<span className="flex-1">{item.label}</span>
						{item.milestone ? (
							<span className="rounded-full bg-surface-tint px-2 py-0.5 text-[11px] font-semibold text-ink-muted">
								{item.milestone}
							</span>
						) : null}
					</Link>
				);
			})}
		</nav>
	);
}
