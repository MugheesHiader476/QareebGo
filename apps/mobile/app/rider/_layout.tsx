import { ModeTabs } from '@/components/mode';

export default function RiderLayout() {
	return (
		<ModeTabs
			mode="rider"
			tabs={[
				{ name: 'jobs', titleKey: 'tabs.jobs', icon: 'radio' },
				{ name: 'active', titleKey: 'tabs.active', icon: 'navigate' },
				{ name: 'earnings', titleKey: 'tabs.earnings', icon: 'cash' },
				{ name: 'account', titleKey: 'tabs.account', icon: 'person-circle' },
			]}
		/>
	);
}
