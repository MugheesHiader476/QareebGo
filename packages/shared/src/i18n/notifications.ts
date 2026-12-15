/**
 * Push / inbox texts in Urdu and English (docs/plan/12 §2–3). Chosen by the recipient's preferred
 * language. QareebGo sends no SMS (D-089): push + the in-app inbox are the only channels.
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
	orderAutoAcceptedShop: {
		title: {
			ur: 'نیا آرڈر خودبخود قبول: {{orderNo}}',
			en: 'New order accepted for you: {{orderNo}}',
		},
		body: {
			ur: '{{count}} اشیاء — {{total}}۔ ابھی پیک کرنا شروع کریں',
			en: '{{count}} items — {{total}}. Start packing now',
		},
	},
	autoAcceptStopped: {
		title: { ur: 'خودکار قبولیت بند ہو گئی', en: 'Auto-accept turned off' },
		body: {
			ur: 'آپ کے قبول کیے گئے آرڈرز 90٪ سے کم ہو گئے۔ آرڈرز اب خود قبول کریں۔',
			en: 'Fewer than 90 % of your orders were kept. Please accept orders yourself now.',
		},
	},
	autoAcceptStoppedByStaff: {
		title: { ur: 'خودکار قبولیت بند کر دی گئی', en: 'Auto-accept turned off' },
		body: {
			ur: 'QareebGo ٹیم نے آپ کی دکان کی خودکار قبولیت بند کی ہے۔ آرڈرز اب خود قبول کریں۔',
			en: 'The QareebGo team turned off auto-accept for your shop. Please accept orders yourself now.',
		},
	},
	shopSuspended: {
		title: { ur: 'آپ کی دکان روک دی گئی ہے', en: 'Your shop is paused' },
		body: {
			ur: 'QareebGo ٹیم نے آپ کی دکان روک دی ہے۔ نئے آرڈرز نہیں آئیں گے، جاری آرڈرز مکمل کریں۔ مدد کے لیے سپورٹ سے رابطہ کریں۔',
			en: 'The QareebGo team paused your shop. No new orders will come; please finish the running ones. Contact support for help.',
		},
	},
	shopRestored: {
		title: { ur: 'آپ کی دکان دوبارہ کھل گئی', en: 'Your shop is back' },
		body: {
			ur: 'آپ کی دکان دوبارہ خریداروں کو نظر آ رہی ہے اور آرڈرز لے سکتی ہے۔',
			en: 'Buyers can see your shop again and it can take orders.',
		},
	},
	testRing: {
		title: { ur: 'آزمائشی گھنٹی', en: 'Test ring' },
		body: {
			ur: 'یہ گھنٹی سنائی دی؟ تو آپ کو آرڈرز کی اطلاع ملے گی۔',
			en: 'Did you hear this? Then order alerts will reach you.',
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
		// {{why}}: the reason sentence from ORDER_END_TEXTS, in the reader's language (D-101).
		body: { ur: 'آرڈر {{orderNo}}: {{why}}', en: 'Order {{orderNo}}: {{why}}' },
	},
	orderCancelledBuyer: {
		title: { ur: 'آرڈر {{orderNo}} منسوخ', en: 'Order {{orderNo}} cancelled' },
		body: { ur: 'وجہ: {{why}}', en: 'Why: {{why}}' },
	},
	orderDeliveryFailedBuyer: {
		title: { ur: 'آرڈر {{orderNo}} ڈیلیور نہیں ہوا', en: 'Order {{orderNo}} not delivered' },
		body: { ur: 'وجہ: {{why}}', en: 'Why: {{why}}' },
	},
	orderTimeoutBuyer: {
		title: { ur: 'دکان نے جواب نہیں دیا', en: 'The shop did not answer' },
		body: {
			ur: 'آرڈر {{orderNo}} منسوخ ہو گیا۔ کسی اور دکان سے آرڈر کریں۔',
			en: 'Order {{orderNo}} was cancelled. Please try another shop.',
		},
	},
	lowStockShop: {
		title: { ur: 'اسٹاک کم ہو رہا ہے', en: 'Running low' },
		body: {
			ur: '{{name}}: صرف {{left}} باقی۔ ختم ہونے سے پہلے مزید منگوا لیں۔',
			en: '{{name}}: only {{left}} left. Restock before it runs out.',
		},
	},
	soldOutShop: {
		title: { ur: 'اسٹاک ختم', en: 'Sold out' },
		body: {
			ur: '{{name}} ختم ہو گیا اور خریداروں کو "دستیاب نہیں" دکھ رہا ہے۔ نیا اسٹاک آنے پر تعداد لکھ دیں۔',
			en: '{{name}} is sold out and shows as unavailable to buyers. Enter the new count when stock arrives.',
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
	riderSuspendedByStaff: {
		title: { ur: 'رائیڈر اکاؤنٹ معطل', en: 'Rider account suspended' },
		body: {
			ur: 'QareebGo ٹیم نے آپ کا رائیڈر اکاؤنٹ روک دیا ہے۔ سپورٹ سے رابطہ کریں۔',
			en: 'The QareebGo team stopped your rider account. Please contact support.',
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
	/** Account security (D-089): tell the real owner at once, on every logged-in phone. */
	securityResetCodeIssued: {
		title: { ur: 'پاس ورڈ ری سیٹ کوڈ جاری ہوا', en: 'Password reset code issued' },
		body: {
			ur: 'قریب گو سپورٹ نے آپ کے اکاؤنٹ کے لیے ری سیٹ کوڈ بنایا ہے۔ اگر آپ نے نہیں مانگا تو فوراً سپورٹ سے رابطہ کریں۔',
			en: 'QareebGo support made a reset code for your account. If you did not ask for it, contact support now.',
		},
	},
	securityPasswordChanged: {
		title: { ur: 'آپ کا پاس ورڈ تبدیل ہوا', en: 'Your password was changed' },
		body: {
			ur: 'اگر یہ آپ نے نہیں کیا تو فوراً قریب گو سپورٹ سے رابطہ کریں۔',
			en: 'If this was not you, contact QareebGo support now.',
		},
	},
} as const satisfies Record<string, NotificationTemplate>;

export type NotificationKey = keyof typeof NOTIFICATION_TEMPLATES;

/** A value is the same in both languages (a number, a name) or given in both (a reason sentence). */
export type NotificationValues = Record<string, string | number | LocalizedText>;

export function renderNotification(
	key: NotificationKey,
	lang: Lang,
	values: NotificationValues,
): { title: string; body: string } {
	const t: NotificationTemplate = NOTIFICATION_TEMPLATES[key];
	const flat = Object.fromEntries(
		Object.entries(values).map(([k, v]) => [k, typeof v === 'object' ? v[lang] : v]),
	);
	return { title: interpolate(t.title[lang], flat), body: interpolate(t.body[lang], flat) };
}
