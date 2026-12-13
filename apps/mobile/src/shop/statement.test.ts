import { describe, expect, it } from 'vitest';
import i18next from 'i18next';
import { en } from '../i18n/en';
import { ur } from '../i18n/ur';
import { statementText } from './statement';

const data = {
	bill: {
		id: '0190f000-0000-7000-8000-000000000001',
		periodStart: '2026-12-07',
		periodEnd: '2026-12-13',
		ordersCount: 2,
		commissionPaisa: 10_000,
		deliveryCutPaisa: 0,
		creditsPaisa: 1_000,
		carriedPaisa: 0,
		amountPaisa: 9_000,
		status: 'ISSUED' as const,
		dueDate: '2026-12-17',
		overdue: false,
		payment: null,
		paidAt: null,
	},
	lines: [
		{
			at: '2026-12-08T10:00:00.000Z',
			kind: 'ORDER_DELIVERED',
			orderNo: 'QG-1001',
			memo: null,
			amountPaisa: 5_000,
			orderItemsPaisa: 100_000,
		},
		{
			at: '2026-12-09T10:00:00.000Z',
			kind: 'ADJUSTMENT',
			orderNo: null,
			memo: 'Complaint credit',
			amountPaisa: -1_000,
			orderItemsPaisa: null,
		},
	],
};

const i18n = i18next.createInstance();
void i18n.init({
	resources: { ur: { translation: ur }, en: { translation: en } },
	lng: 'en',
	interpolation: { escapeValue: false },
});

describe('shop statement text (D-103)', () => {
	it('lists each order with its sale and charge, then the totals', async () => {
		await i18n.changeLanguage('en');
		const text = statementText(i18n.t, data, 'Ali General Store');
		expect(text).toContain('Ali General Store');
		expect(text).toContain('Order QG-1001 (sale Rs 1,000)');
		expect(text).toContain('Credit from QareebGo');
		expect(text).toContain('Bill total: Rs 90');
		expect(text.split('\n')[0]).toContain('2026-12-07');
	});

	it('works in Urdu', async () => {
		await i18n.changeLanguage('ur');
		expect(statementText(i18n.t, data)).toContain('QG-1001');
		await i18n.changeLanguage('en');
	});
});
