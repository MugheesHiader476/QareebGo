/**
 * Push / inbox / SMS texts in Urdu and English (docs/plan/12 §2–3). Chosen by the recipient's
 * preferred language. SMS texts are short (one segment where possible) and never contain more
 * personal data than needed.
 */
import type { Lang } from '../enums';
import { interpolate, type LocalizedText } from './index';

export type NotificationTemplate = { title: LocalizedText; body: LocalizedText };

export const NOTIFICATION_TEMPLATES = {
	orderPlacedShop: {
		title: { ur: 'نیا آرڈر! {{orderNo}}', en: 'New order! {{orderNo}}' },
		body: {
			ur: '{{count}} اشیاء — {{total}}۔ 5 منٹ میں قبول کریں',
			en: '{{count}} items — {{total}}. Accept within 5 minutes',
		},
	},
	orderReminderShop: {
		title: { ur: 'آرڈر {{orderNo}} انتظار میں ہے', en: 'Order {{orderNo}} is waiting' },
		body: {
			ur: 'جلدی قبول کریں، ورنہ آرڈر منسوخ ہو جائے گا',
			en: 'Please accept soon or the order will be cancelled',
		},
	},
	orderPlacedBuyer: {
		title: { ur: 'آرڈر {{orderNo}} بھیج دیا گیا', en: 'Order {{orderNo}} sent' },
		body: {
			ur: '{{shop}} کو آپ کا آرڈر مل گیا ہے۔',
			en: '{{shop}} has received your order.',
		},
	},
	orderConfirmedBuyer: {
		title: { ur: 'آرڈر قبول ہو گیا', en: 'Order accepted' },
		body: {
			ur: '{{shop}} آپ کا آرڈر {{minutes}} منٹ میں تیار کرے گی۔',
			en: '{{shop}} will have your order ready in {{minutes}} minutes.',
		},
	},
	orderRejectedBuyer: {
		title: { ur: 'آرڈر قبول نہیں ہوا', en: 'Order not accepted' },
		body: {
			ur: '{{shop}} آپ کا آرڈر {{orderNo}} پورا نہیں کر سکتی۔',
			en: '{{shop}} cannot fill your order {{orderNo}}.',
		},
	},
	orderCancelledBuyer: {
		title: { ur: 'آرڈر منسوخ', en: 'Order cancelled' },
		body: {
			ur: 'آپ کا آرڈر {{orderNo}} منسوخ ہو گیا ہے۔',
			en: 'Your order {{orderNo}} was cancelled.',
		},
	},
	orderTimeoutBuyer: {
		title: { ur: 'دکان نے جواب نہیں دیا', en: 'The shop did not answer' },
		body: {
			ur: 'آرڈر {{orderNo}} منسوخ ہو گیا۔ کسی اور دکان سے آرڈر کریں۔',
			en: 'Order {{orderNo}} was cancelled. Please try another shop.',
		},
	},
	orderCancelledShop: {
		title: { ur: 'آرڈر {{orderNo}} منسوخ', en: 'Order {{orderNo}} cancelled' },
		body: {
			ur: 'یہ آرڈر منسوخ ہو گیا ہے۔ تیار نہ کریں۔',
			en: 'This order was cancelled. Do not pack it.',
		},
	},
	orderTimeoutShop: {
		title: { ur: 'آرڈر {{orderNo}} منسوخ ہو گیا', en: 'Order {{orderNo}} was cancelled' },
		body: {
			ur: 'آپ نے 5 منٹ میں جواب نہیں دیا۔ دکان بند ہو تو آرڈر روک دیں۔',
			en: 'You did not answer within 5 minutes. Pause orders when the shop is closed.',
		},
	},
	orderReadyBuyer: {
		title: { ur: 'آرڈر تیار ہے', en: 'Order packed' },
		body: { ur: 'آپ کا آرڈر {{orderNo}} پیک ہو گیا ہے۔', en: 'Your order {{orderNo}} is packed.' },
	},
	orderOutForDeliveryBuyer: {
		title: { ur: 'آرڈر راستے میں ہے', en: 'Order on the way' },
		body: {
			ur: 'آپ کا ڈیلیوری کوڈ {{code}} ہے۔ سامان ملنے پر ہی بتائیں۔',
			en: 'Your delivery code is {{code}}. Give it only when you receive the parcel.',
		},
	},
	orderDeliveredBuyer: {
		title: { ur: 'آرڈر مل گیا', en: 'Order delivered' },
		body: { ur: 'QareebGo استعمال کرنے کا شکریہ!', en: 'Thank you for using QareebGo!' },
	},
	orderDeliveredShop: {
		title: { ur: 'آرڈر {{orderNo}} پہنچ گیا', en: 'Order {{orderNo}} delivered' },
		body: { ur: 'رقم: {{total}}', en: 'Amount: {{total}}' },
	},
	verificationApproved: {
		title: { ur: 'مبارک ہو! دکان منظور', en: 'Your shop is approved' },
		body: { ur: 'اب اپنی اشیاء شامل کریں۔', en: 'Add your products now.' },
	},
	verificationRejected: {
		title: { ur: 'دکان منظور نہیں ہوئی', en: 'Shop not approved' },
		body: { ur: 'تفصیل ایپ میں دیکھیں۔', en: 'See the reason in the app.' },
	},
	verificationNeedsInfo: {
		title: { ur: 'دکان کی درخواست میں تبدیلی درکار', en: 'Your shop application needs changes' },
		body: { ur: 'ایپ کھول کر درست کریں۔', en: 'Open the app to fix it.' },
	},
} as const satisfies Record<string, NotificationTemplate>;

export type NotificationKey = keyof typeof NOTIFICATION_TEMPLATES;

/** SMS texts — sent only where the plan lists SMS (costs money). */
export const SMS_TEMPLATES = {
	newOrderFallback: {
		ur: 'QareebGo: نیا آرڈر {{orderNo}}۔ ایپ کھول کر قبول کریں۔',
		en: 'QareebGo: new order {{orderNo}}. Open the app to accept.',
	},
	orderRejected: {
		ur: 'QareebGo: آرڈر {{orderNo}} منسوخ۔ کسی اور دکان سے آرڈر کریں۔',
		en: 'QareebGo: order {{orderNo}} cancelled. Please try another shop.',
	},
	deliveryCode: {
		ur: 'QareebGo: ڈیلیوری کوڈ {{code}}۔ سامان ملنے پر ہی بتائیں۔',
		en: 'QareebGo: delivery code {{code}}. Share only when you get the parcel.',
	},
	verificationResult: {
		ur: 'QareebGo: آپ کی دکان کی درخواست کا فیصلہ ہو گیا۔ ایپ دیکھیں۔',
		en: 'QareebGo: your shop application has been decided. Open the app.',
	},
} as const satisfies Record<string, LocalizedText>;

export type SmsKey = keyof typeof SMS_TEMPLATES;

export function renderNotification(
	key: NotificationKey,
	lang: Lang,
	values: Record<string, string | number>,
): { title: string; body: string } {
	const t: NotificationTemplate = NOTIFICATION_TEMPLATES[key];
	return { title: interpolate(t.title[lang], values), body: interpolate(t.body[lang], values) };
}

export const renderSms = (key: SmsKey, lang: Lang, values: Record<string, string | number>) =>
	interpolate(SMS_TEMPLATES[key][lang], values);
