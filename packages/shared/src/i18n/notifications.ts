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
	// ── M4 riders & delivery ──
	riderApproved: {
		title: { ur: 'مبارک ہو! آپ رائیڈر بن گئے', en: 'You are now a QareebGo rider' },
		body: { ur: 'آن لائن ہوں اور کام لیں۔', en: 'Go online to get delivery jobs.' },
	},
	riderRejected: {
		title: { ur: 'رائیڈر درخواست منظور نہیں ہوئی', en: 'Rider application not approved' },
		body: { ur: 'تفصیل ایپ میں دیکھیں۔', en: 'See the reason in the app.' },
	},
	riderNeedsInfo: {
		title: { ur: 'رائیڈر درخواست میں تبدیلی درکار', en: 'Your rider application needs changes' },
		body: { ur: 'ایپ کھول کر درست کریں۔', en: 'Open the app to fix it.' },
	},
	jobOffer: {
		title: { ur: 'نیا کام! {{fee}}', en: 'New job! {{fee}}' },
		body: {
			ur: '{{shop}} سے — {{distance}}۔ جلدی قبول کریں',
			en: 'From {{shop}} — {{distance}}. Accept quickly',
		},
	},
	riderAssignedShop: {
		title: { ur: 'رائیڈر مل گیا', en: 'Rider found' },
		body: {
			ur: '{{rider}} آرڈر {{orderNo}} لینے آ رہا ہے۔ پک اپ کوڈ دکھائیں۔',
			en: '{{rider}} is coming for order {{orderNo}}. Show the pickup code.',
		},
	},
	riderAssignedBuyer: {
		title: { ur: 'رائیڈر مل گیا', en: 'Rider assigned' },
		body: {
			ur: '{{rider}} آپ کا آرڈر {{orderNo}} لائے گا۔',
			en: '{{rider}} will bring your order {{orderNo}}.',
		},
	},
	noRiderFoundShop: {
		title: { ur: 'کوئی رائیڈر نہیں ملا', en: 'No rider found' },
		body: {
			ur: 'آرڈر {{orderNo}}: دوبارہ تلاش کریں، بونس دیں یا خود پہنچائیں۔',
			en: 'Order {{orderNo}}: search again, add a bonus or deliver yourself.',
		},
	},
	riderDroppedShop: {
		title: { ur: 'رائیڈر نے کام چھوڑ دیا', en: 'Rider dropped the job' },
		body: {
			ur: 'آرڈر {{orderNo}} کے لیے نیا رائیڈر تلاش ہو رہا ہے۔',
			en: 'Looking for a new rider for order {{orderNo}}.',
		},
	},
	riderArrivedBuyer: {
		title: { ur: 'رائیڈر پہنچ گیا', en: 'Rider has arrived' },
		body: {
			ur: 'آرڈر {{orderNo}} لے لیں اور ڈیلیوری کوڈ بتائیں۔',
			en: 'Collect order {{orderNo}} and give the delivery code.',
		},
	},
	returnStartedShop: {
		title: { ur: 'آرڈر واپس آ رہا ہے', en: 'Order coming back' },
		body: {
			ur: 'آرڈر {{orderNo}} نہیں پہنچا۔ رائیڈر کو واپسی کوڈ دیں۔',
			en: 'Order {{orderNo}} was not delivered. Give the rider the return code.',
		},
	},
	jobCancelledRider: {
		title: { ur: 'کام منسوخ', en: 'Job cancelled' },
		body: { ur: 'آرڈر {{orderNo}} منسوخ ہو گیا ہے۔', en: 'Order {{orderNo}} was cancelled.' },
	},
	riderSuspended: {
		title: { ur: 'رائیڈر اکاؤنٹ معطل', en: 'Rider account suspended' },
		body: {
			ur: 'بار بار کام چھوڑنے کی وجہ سے۔ سپورٹ سے رابطہ کریں۔',
			en: 'Too many dropped jobs. Please contact support.',
		},
	},
	// ── M5 money, ratings & complaints ──
	billIssued: {
		title: { ur: 'ہفتہ وار بل: {{amount}}', en: 'Weekly bill: {{amount}}' },
		body: {
			ur: 'QareebGo کمیشن {{due}} تک ادا کریں۔ تفصیل ایپ میں۔',
			en: 'Please pay QareebGo’s commission by {{due}}. Details in the app.',
		},
	},
	billPaid: {
		title: { ur: 'ادائیگی موصول ہو گئی', en: 'Payment received' },
		body: { ur: 'شکریہ! {{amount}} وصول ہو گئے۔', en: 'Thank you! {{amount}} received.' },
	},
	billPaymentRejected: {
		title: { ur: 'ادائیگی کی تصدیق نہیں ہوئی', en: 'Payment not confirmed' },
		body: {
			ur: 'ایپ کھول کر وجہ دیکھیں اور دوبارہ بھیجیں۔',
			en: 'Open the app to see why and send it again.',
		},
	},
	complaintShop: {
		title: { ur: 'آرڈر {{orderNo}} پر شکایت', en: 'Complaint on order {{orderNo}}' },
		body: {
			ur: 'خریدار مطمئن نہیں۔ ایپ میں جواب دیں۔',
			en: 'The buyer is not satisfied. Please answer in the app.',
		},
	},
	complaintMessage: {
		title: { ur: 'شکایت {{orderNo}} میں نیا پیغام', en: 'New message on complaint {{orderNo}}' },
		body: { ur: 'ایپ کھول کر پڑھیں۔', en: 'Open the app to read it.' },
	},
	chatMessageShop: {
		title: {
			ur: 'آرڈر {{orderNo}}: خریدار کا پیغام',
			en: 'Order {{orderNo}}: message from the buyer',
		},
		body: { ur: 'ایپ میں چیٹ کھول کر جواب دیں۔', en: 'Open the chat in the app to reply.' },
	},
	chatMessageBuyer: {
		title: { ur: '{{shop}} کا پیغام', en: 'Message from {{shop}}' },
		body: {
			ur: 'آرڈر {{orderNo}} — ایپ میں چیٹ کھولیں۔',
			en: 'Order {{orderNo}} — open the chat in the app.',
		},
	},
	complaintClosed: {
		title: { ur: 'شکایت {{orderNo}} بند', en: 'Complaint {{orderNo}} closed' },
		body: { ur: 'QareebGo کا فیصلہ ایپ میں دیکھیں۔', en: 'See QareebGo’s decision in the app.' },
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
