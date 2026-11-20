import type { AdminVerificationDetail } from '@qareebgo/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Card, Notice, PageHeader, pkTime, StatusBadge } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { requirePermission, staffApi } from '@/lib/auth';
import { ClaimForm, DecisionForms, RevealCnic } from './decision-forms';

export const metadata: Metadata = { title: 'Review application' };

const DOC_LABELS: Record<string, string> = {
	CNIC_FRONT: 'CNIC front',
	CNIC_BACK: 'CNIC back',
	SELFIE_WITH_CNIC: 'Selfie holding the CNIC',
	SHOP_FRONT: 'Shop front with signboard',
	DRIVING_LICENSE: 'Driving licence',
	VEHICLE_REGISTRATION: 'Vehicle registration book',
	VEHICLE_PHOTO: 'Vehicle with number plate',
};
const VEHICLES: Record<string, string> = {
	BIKE: 'Motorbike',
	RICKSHAW: 'Loader rickshaw',
	PICKUP: 'Pickup',
};
const PAYOUT_LABELS: Record<string, string> = {
	JAZZCASH: 'JazzCash',
	EASYPAISA: 'Easypaisa',
	BANK: 'Bank',
	OFFICE: 'Cash at office',
};
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function Check({ ok, label, detail }: { ok: boolean | null; label: string; detail?: string }) {
	const tone =
		ok === null ? 'text-ink-muted' : ok ? 'text-status-done-fg' : 'text-status-problem-fg';
	return (
		<li className="flex items-start gap-2 text-sm">
			<span aria-hidden className={`mt-0.5 font-bold ${tone}`}>
				{ok === null ? '?' : ok ? '✓' : '✗'}
			</span>
			<span>
				<span className="text-ink-strong">{label}</span>
				{detail ? <span className="block text-xs text-ink-muted">{detail}</span> : null}
			</span>
		</li>
	);
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
	return (
		<div className="grid grid-cols-3 gap-2 py-1.5 text-sm">
			<dt className="text-ink-muted">{label}</dt>
			<dd className="col-span-2 text-ink-strong">{children}</dd>
		</div>
	);
}

export default async function VerificationDetailPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const session = await requirePermission('kyc.review');
	const { id } = await params;
	if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
	let v: AdminVerificationDetail;
	try {
		v = await staffApi<AdminVerificationDetail>(session, `/admin/verifications/${id}`);
	} catch (error) {
		if (error instanceof ApiError && error.status === 404) notFound();
		throw error;
	}
	const canSeeDocs = session.admin.permissions.includes('kyc.documents.view');
	const c = v.checks;
	const shop = v.shop;
	const rider = v.rider;
	const mapLink = shop
		? `https://www.openstreetmap.org/?mlat=${shop.lat}&mlon=${shop.lng}#map=17/${shop.lat}/${shop.lng}`
		: '';
	const title = shop
		? shop.name
		: `Rider: ${v.applicant.fullName ?? '—'} · ${VEHICLES[rider?.vehicleClass ?? ''] ?? ''}`;
	const kind = v.subjectType === 'RIDER' ? 'riders' : 'shops';

	return (
		<div className="space-y-6">
			<PageHeader
				title={title}
				back={{
					href: `/verification?subject=${v.subjectType}`,
					label: `Verification queue (${kind})`,
				}}
				intro={
					<>
						<StatusBadge status={v.status} /> · attempt {v.attempt} · {v.districtName}
						{v.submittedAt ? ` · submitted ${pkTime.format(new Date(v.submittedAt))}` : ''}
					</>
				}
			/>

			<div className="grid gap-6 xl:grid-cols-3">
				<div className="space-y-6 xl:col-span-2">
					<Card title="Photos">
						{canSeeDocs ? (
							<div className="grid gap-4 sm:grid-cols-2">
								{v.documents.map((doc) => (
									<figure key={doc.id} className="space-y-2">
										{doc.fileStatus === 'READY' ? (
											<a href={`/kyc-image/${v.id}/${doc.id}`} target="_blank" rel="noreferrer">
												{/* eslint-disable-next-line @next/next/no-img-element -- private, watermarked, never cached */}
												<img
													src={`/kyc-image/${v.id}/${doc.id}`}
													alt={DOC_LABELS[doc.docType] ?? doc.docType}
													className="aspect-[4/3] w-full rounded-lg border border-surface-line bg-surface-soft object-contain"
												/>
											</a>
										) : (
											<div className="flex aspect-[4/3] items-center justify-center rounded-lg bg-surface-soft text-sm text-ink-muted">
												Photo is still being processed
											</div>
										)}
										<figcaption className="text-sm">
											<span className="font-semibold text-ink-strong">
												{DOC_LABELS[doc.docType] ?? doc.docType}
											</span>
											<span className="block text-xs text-ink-muted">
												{doc.capturedAt
													? `Taken ${pkTime.format(new Date(doc.capturedAt))}`
													: 'No time recorded'}
												{doc.capturedLat !== null
													? ` · GPS ${doc.capturedLat.toFixed(5)}, ${doc.capturedLng?.toFixed(5)}`
													: ' · no GPS'}
											</span>
										</figcaption>
									</figure>
								))}
							</div>
						) : (
							<Notice tone="pending">Your role cannot view identity documents.</Notice>
						)}
						<p className="mt-3 text-xs text-ink-muted">
							Every photo you open is watermarked with your email and recorded in the audit log.
						</p>
					</Card>

					<Card title="Details typed by the owner">
						<dl className="divide-y divide-surface-line">
							<Row label="Name on CNIC">{v.fullNameOnCnic ?? '—'}</Row>
							<Row label="CNIC">
								{canSeeDocs ? (
									<RevealCnic id={v.id} masked={v.cnicMasked} />
								) : (
									(v.cnicMasked ?? '—')
								)}
							</Row>
							<Row label="Date of birth">{v.dateOfBirth ?? '—'}</Row>
							<Row label="Account phone">{v.applicant.phoneMasked}</Row>
							{shop ? (
								<>
									<Row label="Shop">
										{shop.name}
										{shop.nameUr ? (
											<span dir="rtl" className="ml-2">
												{shop.nameUr}
											</span>
										) : null}
										<span className="block text-xs text-ink-muted">
											{shop.shopType?.replaceAll('_', ' ').toLowerCase()}
										</span>
									</Row>
									<Row label="Landmark">{shop.landmarkText ?? '—'}</Row>
									<Row label="Location">
										<a
											href={mapLink}
											target="_blank"
											rel="noreferrer"
											className="text-brand-600 hover:underline">
											{shop.lat.toFixed(5)}, {shop.lng.toFixed(5)} (open map)
										</a>
									</Row>
									<Row label="Hours">
										{shop.hours.length
											? shop.hours
													.map(
														(h) =>
															`${DAYS[h.weekday]} ${h.closed ? 'closed' : `${h.opensAt}–${h.closesAt}`}`,
													)
													.join(' · ')
											: '—'}
									</Row>
									<Row label="Payout">
										{v.payout
											? `${PAYOUT_LABELS[v.payout.method]} · ${v.payout.accountTitle} · ••••${v.payout.accountLast4}${v.payout.bankName ? ` · ${v.payout.bankName}` : ''}`
											: '—'}
									</Row>
								</>
							) : null}
							{rider ? (
								<>
									<Row label="Vehicle">{VEHICLES[rider.vehicleClass] ?? rider.vehicleClass}</Row>
									<Row label="Number plate">{rider.vehicleNumber ?? '—'}</Row>
									<Row label="Emergency contact">
										{rider.emergencyContactName ?? '—'}
										{rider.emergencyContactPhone ? (
											<a
												href={`tel:${rider.emergencyContactPhone}`}
												className="ml-2 text-brand-600 hover:underline">
												{rider.emergencyContactPhone}
											</a>
										) : null}
										<span className="block text-xs text-ink-muted">
											Call them: do they know the rider and confirm the name?
										</span>
									</Row>
									<Row label="District">{v.districtName}</Row>
								</>
							) : null}
						</dl>
					</Card>

					{v.history.length ? (
						<Card title="Earlier applications">
							<ul className="space-y-2 text-sm">
								{v.history.map((h) => (
									<li key={h.id}>
										Attempt {h.attempt}: <StatusBadge status={h.status} />{' '}
										{h.decidedAt ? pkTime.format(new Date(h.decidedAt)) : ''}{' '}
										{h.decisionReason ? `— ${h.decisionReason}` : ''}
									</li>
								))}
							</ul>
						</Card>
					) : null}
				</div>

				<div className="space-y-6">
					<Card title="Automatic checks">
						<ul className="space-y-2">
							<Check
								ok={c.ageYears === null ? null : c.ageYears >= 18}
								label="18 or older"
								detail={c.ageYears === null ? undefined : `${c.ageYears} years`}
							/>
							<Check ok={!c.cnicBanned} label="CNIC not on the ban list" />
							<Check
								ok={c.cnicUsedByOtherShops === 0}
								label={`CNIC not used by another ${shop ? 'shop' : 'rider'}`}
								detail={
									c.cnicUsedByOtherShops
										? `${c.cnicUsedByOtherShops} other application(s)`
										: undefined
								}
							/>
							{shop ? (
								<>
									<Check ok={c.pinInServiceArea} label="Shop pin inside a service area" />
									<Check
										ok={c.shopPhotoInServiceArea}
										label="Shop photo taken inside a service area"
									/>
									<Check
										ok={
											c.shopPhotoDistanceMeters === null ? null : c.shopPhotoDistanceMeters <= 300
										}
										label="Shop photo taken near the pin"
										detail={
											c.shopPhotoDistanceMeters === null
												? 'No photo location'
												: `${c.shopPhotoDistanceMeters} m from the pin`
										}
									/>
									<Check
										ok={c.payoutTitleMatchesCnicName}
										label="Payout account name matches CNIC name"
									/>
								</>
							) : (
								<Check
									ok={v.documents.some((d) => d.docType === 'DRIVING_LICENSE')}
									label="Driving licence photo sent"
								/>
							)}
						</ul>
						<p className="mt-3 text-xs text-ink-muted">These help you; you still decide.</p>
					</Card>

					<Card title="Decision">
						{v.status === 'SUBMITTED' ? (
							<ClaimForm id={v.id} label="Claim and start review" />
						) : v.status === 'UNDER_REVIEW' && v.claimedByMe ? (
							<DecisionForms id={v.id} subject={v.subjectType} />
						) : v.status === 'UNDER_REVIEW' ? (
							<div className="space-y-3 text-sm">
								<p>
									<strong>{v.reviewer?.email}</strong> is reviewing this
									{v.claimedAt ? ` since ${pkTime.format(new Date(v.claimedAt))}` : ''}. You can
									take it over after 30 minutes without a decision.
								</p>
								<ClaimForm id={v.id} label="Take over" />
							</div>
						) : (
							<div className="space-y-2 text-sm">
								<p>
									Decided {v.decidedAt ? pkTime.format(new Date(v.decidedAt)) : ''} by{' '}
									{v.reviewer?.email ?? '—'}.
								</p>
								{v.decisionCode ? (
									<p>Reason: {v.decisionCode.replaceAll('_', ' ').toLowerCase()}</p>
								) : null}
								{v.decisionReason ? <p>“{v.decisionReason}”</p> : null}
							</div>
						)}
					</Card>
				</div>
			</div>
		</div>
	);
}
