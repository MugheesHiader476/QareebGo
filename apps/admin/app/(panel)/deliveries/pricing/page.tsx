/**
 * Delivery prices (task 4.4; docs/plan/11 Pricing, 08 §4): per district and vehicle — base, per
 * km, minimum, free km, QareebGo's cut and the night extra — with a preview using the same
 * formula as checkout. Saving never edits the old rule: it closes it and starts a new one.
 */
import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, formatPaisa, Notice, PageHeader, pkTime } from '@/components/ui';
import { requirePermission, staffApi } from '@/lib/auth';
import { FeeRuleForm, type RuleDefaults } from '../forms';

export const metadata: Metadata = { title: 'Delivery prices' };

type FeeRule = RuleDefaults & { id: string; districtId: string; validFrom: string };
type District = { id: string; nameEn: string };

const LABEL: Record<string, string> = {
	BIKE: 'Bike',
	RICKSHAW: 'Loader rickshaw',
	PICKUP: 'Pickup',
};

export default async function PricingPage({
	searchParams,
}: {
	searchParams: Promise<{ district?: string }>;
}) {
	const session = await requirePermission('orders.view');
	const districts = (await staffApi<{ items: District[] }>(session, '/districts')).items;
	const { district } = await searchParams;
	const current = districts.find((d) => d.id === district) ?? districts[0];
	const canEdit = session.admin.permissions.includes('settings.manage');
	const rules = current
		? await staffApi<{ items: FeeRule[]; defaults: RuleDefaults[] }>(
				session,
				`/admin/fee-rules?districtId=${current.id}`,
			)
		: null;

	return (
		<div className="space-y-6">
			<PageHeader
				title="Delivery prices"
				back={{ href: '/deliveries', label: 'Riders & delivery' }}
				intro="What the buyer pays for delivery, and how much goes to the rider. Changes apply to new quotes at once; placed orders keep their price."
			/>
			{districts.length > 1 ? (
				<div className="flex flex-wrap gap-2 text-sm">
					{districts.map((d) => (
						<Link
							key={d.id}
							href={`/deliveries/pricing?district=${d.id}`}
							className={`rounded-full px-3 py-1 font-semibold ${d.id === current?.id ? 'bg-brand-600 text-white' : 'bg-surface-soft text-ink'}`}>
							{d.nameEn}
						</Link>
					))}
				</div>
			) : null}
			{!current || !rules ? <Notice>No live district yet.</Notice> : null}
			{!canEdit ? <Notice tone="pending">Only a super admin can change prices.</Notice> : null}
			{current && rules
				? rules.defaults.map((def) => {
						const own = rules.items.find((r) => r.vehicleClass === def.vehicleClass);
						const rule = own ?? def;
						return (
							<Card
								key={def.vehicleClass}
								title={`${LABEL[def.vehicleClass] ?? def.vehicleClass} — ${current.nameEn}`}>
								<p className="mb-3 text-sm text-ink-muted">
									{own
										? `In force since ${pkTime.format(new Date(own.validFrom))}.`
										: 'Using the plan’s starting prices (no district price saved yet).'}{' '}
									Now: {formatPaisa(rule.basePaisa)} + {formatPaisa(rule.perKmPaisa)}/km after{' '}
									{rule.freeKm} km, at least {formatPaisa(rule.minPaisa)}; QareebGo keeps{' '}
									{rule.platformCutBps / 100} %, night +{rule.nightSurchargeBps / 100} %.
								</p>
								{canEdit ? <FeeRuleForm districtId={current.id} rule={rule} /> : null}
							</Card>
						);
					})
				: null}
		</div>
	);
}
