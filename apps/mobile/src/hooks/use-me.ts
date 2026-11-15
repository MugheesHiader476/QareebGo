import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api } from '@/api';
import { useSession } from '@/state/session';

/** The logged-in account (/me), kept in the session store for quick access. */
export function useMe() {
	const loggedIn = useSession((s) => s.loggedIn);
	const setUser = useSession((s) => s.setUser);
	const query = useQuery({ queryKey: ['me'], queryFn: () => api.me.get(), enabled: loggedIn });
	useEffect(() => {
		if (query.data) setUser(query.data);
	}, [query.data, setUser]);
	return query;
}
