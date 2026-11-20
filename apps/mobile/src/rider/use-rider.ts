/** The rider profile + application, and keeping location sharing in step with online / on-job. */
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api } from '@/api';
import { useSession } from '@/state/session';
import { startTracking, stopTracking } from './location';
import { RIDER_KEYS } from './queries';

export function useRider() {
	const loggedIn = useSession((s) => s.loggedIn);
	return useQuery({
		queryKey: RIDER_KEYS.me,
		queryFn: () => api.rider.me(),
		enabled: loggedIn,
		refetchInterval: 60_000,
	});
}

/** Online → a point every 30 s; on a job → every 10 s; otherwise location sharing stops. */
export function useRiderTracking(availability: string | undefined) {
	useEffect(() => {
		const mode = availability === 'ON_JOB' ? 'job' : availability === 'ONLINE' ? 'online' : null;
		if (mode) void startTracking(mode).catch(() => undefined);
		else void stopTracking();
	}, [availability]);
}
