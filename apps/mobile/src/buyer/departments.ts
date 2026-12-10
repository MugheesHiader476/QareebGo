import type { IconName } from '@/components/ui';

/** One clear picture per department so people find their aisle without reading. */
export const DEPARTMENT_ICONS: Record<string, IconName> = {
	grocery: 'basket-outline',
	'fresh-food': 'nutrition-outline',
	household: 'home-outline',
	'personal-care': 'sparkles-outline',
	health: 'medkit-outline',
	'clothing-shoes': 'shirt-outline',
	'mobiles-electronics': 'phone-portrait-outline',
	'home-appliances': 'tv-outline',
	furniture: 'bed-outline',
	'hardware-building': 'hammer-outline',
	agriculture: 'leaf-outline',
	livestock: 'paw-outline',
	'stationery-school': 'book-outline',
	'kids-toys': 'happy-outline',
	'bike-auto': 'car-sport-outline',
};

export const departmentIcon = (slug: string): IconName =>
	DEPARTMENT_ICONS[slug] ?? 'pricetag-outline';
