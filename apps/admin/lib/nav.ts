/**
 * Sidebar sections (docs/plan/11). Each is shown only to staff whose role has the permission —
 * the API enforces the same permissions, so hiding is convenience, not security.
 * `milestone` marks sections that arrive later in the roadmap.
 */
export type NavItem = {
	href: string;
	label: string;
	icon: IconName;
	permission?: string;
	milestone?: string;
};

export type IconName =
	'home' | 'shield' | 'users' | 'store' | 'tag' | 'truck' | 'chat' | 'wallet' | 'settings' | 'list';

export const NAV: NavItem[] = [
	{ href: '/', label: 'Dashboard', icon: 'home' },
	{
		href: '/verification',
		label: 'Verification',
		icon: 'shield',
		permission: 'kyc.review',
		milestone: 'M2',
	},
	{ href: '/users', label: 'Users', icon: 'users', permission: 'users.suspend', milestone: 'M2' },
	{
		href: '/catalog',
		label: 'Catalog',
		icon: 'tag',
		permission: 'catalog.manage',
		milestone: 'M2',
	},
	{ href: '/orders', label: 'Orders', icon: 'store', permission: 'orders.view', milestone: 'M3' },
	{
		href: '/deliveries',
		label: 'Riders & delivery',
		icon: 'truck',
		permission: 'orders.manage',
		milestone: 'M4',
	},
	{
		href: '/support',
		label: 'Support tickets',
		icon: 'chat',
		permission: 'tickets.manage',
		milestone: 'M5',
	},
	{
		href: '/finance',
		label: 'Finance',
		icon: 'wallet',
		permission: 'finance.deposits',
		milestone: 'M5',
	},
	{
		href: '/settings',
		label: 'Settings',
		icon: 'settings',
		permission: 'settings.manage',
		milestone: 'M6',
	},
	{ href: '/audit', label: 'Audit log', icon: 'list', permission: 'audit.view' },
];

export const visibleNav = (permissions: string[]) =>
	NAV.filter((item) => !item.permission || permissions.includes(item.permission));

export const ROLE_LABELS: Record<string, string> = {
	SUPER_ADMIN: 'Super admin',
	OPS: 'Operations',
	FINANCE: 'Finance',
	CATALOG: 'Catalog',
	SUPPORT: 'Support',
};
