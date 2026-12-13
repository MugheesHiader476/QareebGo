import { useBatteryGuideOnce } from '@/battery/use-guide-once';
import { ModeTabs } from '@/components/mode';
import { useRider, useRiderTracking } from '@/rider/use-rider';

export default function RiderLayout() {
	const rider = useRider();
	useRiderTracking(
		rider.data?.rider?.status === 'ACTIVE' ? rider.data.rider.availability : undefined,
	);
	useBatteryGuideOnce('rider', rider.data?.rider?.status === 'ACTIVE');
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
