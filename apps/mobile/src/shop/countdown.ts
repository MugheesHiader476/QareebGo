/** Time left for the shop to answer a new order, counting down locally from the server's value. */
import { useEffect, useState } from 'react';

export function useCountdown(seconds: number | null, since: number) {
	const [now, setNow] = useState(Date.now());
	useEffect(() => {
		if (seconds === null) return undefined;
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [seconds]);
	if (seconds === null) return null;
	return Math.max(0, seconds - Math.floor((now - since) / 1000));
}

/** 272 → "4:32" */
export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
