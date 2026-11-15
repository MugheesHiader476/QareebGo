import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import QRCode from 'qrcode';
import { AuthCard } from '@/components/auth-card';
import { CHALLENGE_COOKIE, readChallenge } from '@/lib/session';
import { CodeForm } from './code-form';

export const metadata: Metadata = { title: 'Enter code' };

export default async function VerifyPage({
	searchParams,
}: {
	searchParams: Promise<{ next?: string }>;
}) {
	const { next } = await searchParams;
	const challenge = await readChallenge((await cookies()).get(CHALLENGE_COOKIE)?.value);
	if (!challenge) redirect('/login?reason=expired');

	const setup = Boolean(challenge.otpauthUrl);
	// The QR code is drawn on the server; the secret never goes through any third-party service.
	const qr = challenge.otpauthUrl
		? await QRCode.toDataURL(challenge.otpauthUrl, {
				margin: 1,
				width: 220,
				errorCorrectionLevel: 'M',
			})
		: null;

	return (
		<AuthCard
			title={setup ? 'Set up 2-step login' : 'Enter your code'}
			subtitle={
				setup
					? 'Step 2 of 2 — first time only: connect your authenticator app'
					: 'Step 2 of 2 — 6-digit code from your authenticator app'
			}>
			{setup && qr ? (
				<div className="mb-6 space-y-4">
					<ol className="list-decimal space-y-1 pl-5 text-sm text-ink">
						<li>Open Google Authenticator or Microsoft Authenticator on your phone.</li>
						<li>Tap “+” and scan this QR code.</li>
						<li>Type the 6-digit code it shows below.</li>
					</ol>
					<div className="flex justify-center rounded-lg border border-surface-line bg-white p-3">
						{/* eslint-disable-next-line @next/next/no-img-element -- local data URL, not a remote image */}
						<img src={qr} alt="QR code for your authenticator app" width={220} height={220} />
					</div>
					<details className="text-sm text-ink-muted">
						<summary className="cursor-pointer font-semibold text-ink">
							Can’t scan? Enter this key instead
						</summary>
						<code className="mt-2 block break-all rounded bg-surface-soft p-2 font-mono text-ink-strong">
							{challenge.manualKey}
						</code>
					</details>
				</div>
			) : null}
			<p className="mb-4 text-sm text-ink-muted">
				Signed in as <span className="font-semibold text-ink-strong">{challenge.email}</span>
			</p>
			<CodeForm next={next ?? '/'} />
			<p className="mt-4 text-center text-sm">
				<Link href="/login" className="font-semibold text-brand-600 hover:underline">
					Use a different account
				</Link>
			</p>
		</AuthCard>
	);
}
