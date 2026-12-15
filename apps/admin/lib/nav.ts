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
	| 'home'
	| 'shield'
	| 'users'
	| 'store'
	| 'bag'
	| 'tag'
	| 'truck'
	| 'chat'
	| 'wallet'
	| 'settings'
	| 'list'
	| 'chart';

export const NAV: NavItem[] = [
	{ href: '/', label: 'Dashboard', icon: 'home' },
	{
		href: '/verification',
		label: 'Verification',
		icon: 'shield',
		permission: 'kyc.review',
	},
	{
		href: '/users',
		label: 'Users',
		icon: 'users',
		permission: 'users.login_reset',
	},
	{
		href: '/catalog',
		label: 'Catalog',
		icon: 'tag',
		permission: 'catalog.manage',
	},
	{ href: '/orders', label: 'Orders', icon: 'bag', permission: 'orders.view' },
	{ href: '/shops', label: 'Shops', icon: 'store', permission: 'orders.view' },
	{ href: '/kpi', label: 'Pilot numbers', icon: 'chart', permission: 'orders.manage' },
	{
		href: '/deliveries',
		label: 'Riders & delivery',
		icon: 'truck',
		permission: 'orders.view',
	},
	{
		href: '/support',
		label: 'Support tickets',
		icon: 'chat',
		permission: 'tickets.manage',
	},
	{
		href: '/finance',
		label: 'Finance',
		icon: 'wallet',
		permission: 'finance.deposits',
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
