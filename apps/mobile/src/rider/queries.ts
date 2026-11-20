/** Query keys for rider mode (TanStack Query cache). Never persisted offline (D-063). */
export const RIDER_KEYS = {
	me: ['rider'] as const,
	offers: ['rider-offers'] as const,
	active: ['rider-active'] as const,
	job: (id: string) => ['rider-job', id] as const,
	earnings: ['rider-earnings'] as const,
	history: ['rider-history'] as const,
};
