/**
 * A weekly bill as plain text the shopkeeper can share (WhatsApp, SMS, save) — doc 18 §2.7, D-103.
 * Plain text on purpose: it needs no extra app or printer and reads the same in Urdu and English.
 */
import { formatPKR, type BillStatementView } from '@qareebgo/shared';
import type { TFunction } from 'i18next';

export function statementText(t: TFunction, data: BillStatementView, shopName?: string): string {
	const b = data.bill;
	const out: string[] = [
		t('statement.title', { from: b.periodStart, to: b.periodEnd }),
		...(shopName ? [shopName] : []),
		'',
		t('statement.orders'),
	];
	for (const l of data.lines) {
		const day = l.at.slice(0, 10);
		const label = l.orderNo
			? l.orderItemsPaisa !== null
				? t('statement.orderLine', { orderNo: l.orderNo, sale: formatPKR(l.orderItemsPaisa) })
				: t('statement.orderLineNoSale', { orderNo: l.orderNo })
			: t(`statement.kinds.${l.kind}`, { defaultValue: l.memo ?? l.kind });
		out.push(`${day}  ${label}: ${formatPKR(l.amountPaisa)}`);
	}
	if (data.lines.length === 0) out.push(t('statement.none'));
	out.push(
		'',
		`${t('money.ordersCount', { count: b.ordersCount })}`,
		`${t('money.commission')}: ${formatPKR(b.commissionPaisa)}`,
	);
	if (b.deliveryCutPaisa) out.push(`${t('money.deliveryCut')}: ${formatPKR(b.deliveryCutPaisa)}`);
	if (b.creditsPaisa) out.push(`${t('money.credits')}: ${formatPKR(-b.creditsPaisa)}`);
	if (b.carriedPaisa) out.push(`${t('money.carried')}: ${formatPKR(b.carriedPaisa)}`);
	out.push(
		`${t('money.total')}: ${formatPKR(b.amountPaisa)}`,
		`${t('statement.status')}: ${b.overdue ? t('money.overdue') : t(`money.statuses.${b.status}`)}`,
	);
	return out.join('\n');
}
