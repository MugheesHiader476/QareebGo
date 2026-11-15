import type { Metadata } from 'next';
import { AuthCard } from '@/components/auth-card';
import { LoginForm } from './login-form';

export const metadata: Metadata = { title: 'Log in' };

const NOTICES: Record<string, string> = {
	expired: 'Your session ended. Please log in again.',
	'logged-out': 'You have been logged out.',
};

export default async function LoginPage({
	searchParams,
}: {
	searchParams: Promise<{ next?: string; reason?: string }>;
}) {
	const { next, reason } = await searchParams;
	return (
		<AuthCard
			title="Staff log in"
			subtitle="Step 1 of 2 — email and password"
			notice={reason ? (NOTICES[reason] ?? null) : null}>
			<LoginForm next={next ?? '/'} />
		</AuthCard>
	);
}
