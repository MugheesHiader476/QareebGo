/**
 * Users (D-089): find an account by phone number, give a one-time password reset code after an
 * identity check, and suspend / ban / restore. QareebGo has no SMS — this is the recovery path for
 * people who lost their recovery code.
 */
import type { AdminUserView } from '@qareebgo/shared';
import type { Metadata } from 'next';
import {
	Card,
	inputClass,
	buttonClass,
	Notice,
	PageHeader,
	pkTime,
	StatusBadge,
} from '@/components/ui';
import { ApiError } from '@/lib/api';
import { requirePermission, staffApi } from '@/lib/auth';
import { ResetCodeForm, StatusForm } from './forms';

export const metadata: Metadata = { title: 'Users' };

const yesNo = (v: boolean) => (v ? 'Yes' : 'No');

export default async function UsersPage({
	searchParams,
}: {
	searchParams: Promise<{ phone?: string }>;
}) {
	const session = await requirePermission('users.login_reset');
	const phone = ((await searchParams).phone ?? '').trim().slice(0, 20);
	let user: AdminUserView | null = null;
	let problem: string | null = null;
	if (phone) {
		try {
			user = await staffApi<AdminUserView>(
				session,
				`/admin/users/lookup?${new URLSearchParams({ phone })}`,
			);
		} catch (error) {
			if (error instanceof ApiError && (error.status === 404 || error.status === 400))
				problem = error.status === 404 ? 'No account with this number.' : 'Check the phone number.';
			else throw error;
		}
	}
	const can = session.admin.permissions;

	return (
		<div className="space-y-6">
			<PageHeader
				title="Users"
				intro="Help someone who cannot log in. QareebGo sends no SMS: people reset their password with the recovery code they saved, or with a one-time code you give them after checking who they are."
			/>
			<form role="search" className="flex flex-wrap items-end gap-3">
				<label className="text-sm">
					<span className="mb-1 block font-semibold text-ink-strong">Mobile number</span>
					<input
						name="phone"
						defaultValue={phone}
						inputMode="tel"
						placeholder="0300 1234567"
						className={inputClass}
					/>
				</label>
				<button type="submit" className={buttonClass}>
					Find
				</button>
			</form>
			{problem ? <Notice>{problem}</Notice> : null}

			{user ? (
				<div className="grid gap-6 lg:grid-cols-2">
					<Card title="Account">
						<dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
							<dt className="text-ink-muted">Name</dt>
							<dd>{user.fullName ?? '—'}</dd>
							<dt className="text-ink-muted">Number</dt>
							<dd className="font-mono">{user.phone}</dd>
							<dt className="text-ink-muted">Account type</dt>
							<dd>{user.accountType.replace('_', ' ').toLowerCase()}</dd>
							<dt className="text-ink-muted">Status</dt>
							<dd>
								<StatusBadge status={user.status} />
								{user.banned ? (
									<span className="ms-2 text-xs text-ink-muted">number blocked</span>
								) : null}
							</dd>
							<dt className="text-ink-muted">Joined</dt>
							<dd>{pkTime.format(new Date(user.createdAt))}</dd>
							<dt className="text-ink-muted">Last login</dt>
							<dd>{user.lastLoginAt ? pkTime.format(new Date(user.lastLoginAt)) : '—'}</dd>
							<dt className="text-ink-muted">Has a password</dt>
							<dd>{yesNo(user.hasPassword)}</dd>
							<dt className="text-ink-muted">Number ownership proved</dt>
							<dd>
								{user.phoneVerified ? `Yes (${user.phoneVerificationMethod ?? 'unknown'})` : 'No'}
							</dd>
							<dt className="text-ink-muted">KYC on file</dt>
							<dd>{yesNo(user.kycOnFile)}</dd>
							<dt className="text-ink-muted">Orders</dt>
							<dd>{user.ordersCount}</dd>
							<dt className="text-ink-muted">Reset code active</dt>
							<dd>
								{user.resetCodeActiveUntil
									? `until ${pkTime.format(new Date(user.resetCodeActiveUntil))}`
									: 'No'}
							</dd>
						</dl>
					</Card>
					<div className="space-y-6">
						<Card title="One-time reset code">
							{user.status === 'ACTIVE' ? (
								<ResetCodeForm
									userId={user.id}
									kycOnFile={user.kycOnFile}
									ordersCount={user.ordersCount}
									superAdmin={session.admin.role === 'SUPER_ADMIN'}
								/>
							) : (
								<p className="text-sm text-ink-muted">Only active accounts can get a code.</p>
							)}
						</Card>
						{can.includes('users.suspend') && user.status !== 'DELETED' ? (
							<Card title="Suspend or ban">
								<StatusForm userId={user.id} status={user.status} />
							</Card>
						) : null}
					</div>
				</div>
			) : null}
		</div>
	);
}
