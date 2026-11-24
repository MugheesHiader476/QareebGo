/** The three kinds of account a person picks on the welcome screen (D-082). */
import type { IconName } from '@/components/ui';
import type { Mode } from '@/state/session';

export const ACCOUNT_CHOICES: { mode: Mode; icon: IconName }[] = [
	{ mode: 'buyer', icon: 'bag-handle-outline' },
	{ mode: 'shop', icon: 'storefront-outline' },
	{ mode: 'rider', icon: 'bicycle-outline' },
];

export const ICON_OF: Record<Mode, IconName> = {
	buyer: 'bag-handle-outline',
	shop: 'storefront-outline',
	rider: 'bicycle-outline',
};
