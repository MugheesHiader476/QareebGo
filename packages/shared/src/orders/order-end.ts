/**
 * Why did my order end without delivery? (doc 18 §2.7, D-101.) One plain sentence in Urdu and English for every
 * way an order can be rejected, cancelled or not delivered, so the order screen and the buyer's push say the same.
 * Unknown codes fall back to the "other reason" sentence of the same group, so a new code never shows nothing.
 */
import type { LocalizedText } from '../i18n';

const T = (en: string, ur: string): LocalizedText => ({ en, ur });

export const ORDER_END_TEXTS = {
	SHOP_TIMEOUT: T(
		'The shop did not answer in time, so QareebGo cancelled the order. Please try another shop.',
		'دکان نے وقت پر جواب نہیں دیا، اس لیے QareebGo نے آرڈر منسوخ کر دیا۔ کسی اور دکان سے آرڈر کریں۔',
	),
	SYSTEM: T(
		'QareebGo cancelled this order automatically.',
		'QareebGo نے یہ آرڈر خودبخود منسوخ کر دیا۔',
	),
	SHOP_UNAVAILABLE: T(
		'The shop is no longer available on QareebGo, so the order was cancelled. Please try another shop.',
		'یہ دکان اب QareebGo پر دستیاب نہیں، اس لیے آرڈر منسوخ کر دیا گیا۔ کسی اور دکان سے آرڈر کریں۔',
	),
	BUYER: T('You cancelled this order.', 'آپ نے یہ آرڈر منسوخ کیا۔'),
	ADMIN: T(
		'The QareebGo team cancelled this order. Contact support if you have a question.',
		'QareebGo ٹیم نے یہ آرڈر منسوخ کیا۔ کوئی سوال ہو تو سپورٹ سے رابطہ کریں۔',
	),
	SHOP_REJECT_OUT_OF_STOCK: T(
		'The shop could not accept: some items are out of stock. Try another shop.',
		'دکان آرڈر قبول نہیں کر سکی: کچھ چیزیں ختم ہیں۔ کسی اور دکان سے آرڈر کریں۔',
	),
	SHOP_REJECT_SHOP_CLOSING: T(
		'The shop could not accept because it is closing. Try again when it opens, or try another shop.',
		'دکان بند ہو رہی تھی اس لیے آرڈر قبول نہیں ہوا۔ دکان کھلنے پر دوبارہ کوشش کریں یا کسی اور دکان سے آرڈر کریں۔',
	),
	SHOP_REJECT_TOO_FAR: T(
		'The shop could not accept: your address is too far for them.',
		'دکان آرڈر قبول نہیں کر سکی: آپ کا پتہ ان کے لیے بہت دور ہے۔',
	),
	SHOP_REJECT_PRICE_CHANGED: T(
		'The shop could not accept because a price has changed. Check the new price and order again.',
		'قیمت بدل گئی تھی اس لیے دکان نے آرڈر قبول نہیں کیا۔ نئی قیمت دیکھ کر دوبارہ آرڈر کریں۔',
	),
	SHOP_REJECT_OTHER: T('The shop could not accept this order.', 'دکان یہ آرڈر قبول نہیں کر سکی۔'),
	SHOP_CANCEL_OUT_OF_STOCK: T(
		'The shop cancelled after accepting: some items ran out. Try another shop.',
		'دکان نے قبول کرنے کے بعد آرڈر منسوخ کیا: کچھ چیزیں ختم ہو گئیں۔ کسی اور دکان سے آرڈر کریں۔',
	),
	SHOP_CANCEL_SHOP_CLOSING: T(
		'The shop cancelled after accepting because it is closing.',
		'دکان بند ہو رہی تھی اس لیے اس نے قبول کرنے کے بعد آرڈر منسوخ کیا۔',
	),
	SHOP_CANCEL_TOO_FAR: T(
		'The shop cancelled after accepting: your address is too far for them.',
		'دکان نے قبول کرنے کے بعد آرڈر منسوخ کیا: آپ کا پتہ ان کے لیے بہت دور ہے۔',
	),
	SHOP_CANCEL_PRICE_CHANGED: T(
		'The shop cancelled after accepting because a price has changed. Check the new price and order again.',
		'قیمت بدلنے کی وجہ سے دکان نے آرڈر منسوخ کیا۔ نئی قیمت دیکھ کر دوبارہ آرڈر کریں۔',
	),
	SHOP_CANCEL_OTHER: T(
		'The shop cancelled this order after accepting it.',
		'دکان نے قبول کرنے کے بعد یہ آرڈر منسوخ کیا۔',
	),
	FAILED_BUYER_UNREACHABLE: T(
		'The delivery person could not reach you at your address, so the parcel goes back to the shop.',
		'ڈیلیوری والا آپ سے رابطہ نہیں کر سکا، اس لیے پارسل دکان کو واپس جا رہا ہے۔',
	),
	FAILED_BUYER_REFUSED: T(
		'The parcel was refused at the door, so it goes back to the shop.',
		'دروازے پر پارسل لینے سے انکار ہوا، اس لیے یہ دکان کو واپس جا رہا ہے۔',
	),
	FAILED_WRONG_ADDRESS: T(
		'The address could not be found, so the parcel goes back to the shop. Please check your address.',
		'پتہ نہیں مل سکا، اس لیے پارسل دکان کو واپس جا رہا ہے۔ اپنا پتہ چیک کر لیں۔',
	),
	FAILED_ACCIDENT: T(
		'The rider had an accident on the way and could not deliver. The parcel goes back to the shop.',
		'راستے میں رائیڈر کا حادثہ ہو گیا اور ڈیلیوری نہیں ہو سکی۔ پارسل دکان کو واپس جا رہا ہے۔',
	),
	FAILED_PARCEL_DAMAGED: T(
		'The parcel was damaged on the way, so it was not delivered. It goes back to the shop.',
		'راستے میں پارسل خراب ہو گیا، اس لیے ڈیلیور نہیں ہوا۔ یہ دکان کو واپس جا رہا ہے۔',
	),
	FAILED_OTHER: T(
		'The parcel could not be delivered and goes back to the shop.',
		'پارسل ڈیلیور نہیں ہو سکا اور دکان کو واپس جا رہا ہے۔',
	),
} as const satisfies Record<string, LocalizedText>;

export type OrderEndKey = keyof typeof ORDER_END_TEXTS;

/** Shown under the reason for a rejected or cancelled order (nothing was handed over). */
export const ORDER_END_OWES_NOTHING = T(
	'You owe nothing for this order. If you already sent money to the shop, the shop must return it.',
	'اس آرڈر کے لیے آپ کو کچھ ادا نہیں کرنا۔ اگر آپ نے دکان کو پہلے پیسے بھیجے تھے تو دکان انہیں واپس کرے گی۔',
);

const pick = (prefix: string, code: string | null | undefined): OrderEndKey => {
	const key = `${prefix}_${code ?? 'OTHER'}`;
	return (key in ORDER_END_TEXTS ? key : `${prefix}_OTHER`) as OrderEndKey;
};

/** The reason key for an order that ended (status + who ended it + reason code), or null if it did not end badly. */
export function orderEndKey(
	status: string,
	actor: string | null | undefined,
	code: string | null | undefined,
): OrderEndKey | null {
	switch (status) {
		case 'REJECTED':
			return pick('SHOP_REJECT', code);
		case 'CANCELLED':
			if (code === 'SHOP_TIMEOUT') return 'SHOP_TIMEOUT';
			if (code === 'SHOP_UNAVAILABLE') return 'SHOP_UNAVAILABLE';
			if (actor === 'BUYER') return 'BUYER';
			if (actor === 'ADMIN') return 'ADMIN';
			if (actor === 'SHOP') return pick('SHOP_CANCEL', code);
			return 'SYSTEM';
		case 'DELIVERY_FAILED':
		case 'RETURNED':
			return pick('FAILED', code);
		default:
			return null;
	}
}

type EndInput = {
	status: string;
	cancelReasonCode: string | null;
	timeline: ReadonlyArray<{ toStatus: string; actorType: string; reason: string | null }>;
};

/** Reads the order view: the last REJECTED / CANCELLED / DELIVERY_FAILED event says who and why. */
export function explainOrderEnd(order: EndInput): {
	key: OrderEndKey;
	text: LocalizedText;
	owesNothing: boolean;
} | null {
	const eventStatus = order.status === 'RETURNED' ? 'DELIVERY_FAILED' : order.status;
	const event = [...order.timeline].reverse().find((e) => e.toStatus === eventStatus);
	const code =
		order.status === 'REJECTED' || order.status === 'CANCELLED'
			? (order.cancelReasonCode ?? event?.reason)
			: event?.reason;
	const key = orderEndKey(order.status, event?.actorType, code);
	if (!key) return null;
	return {
		key,
		text: ORDER_END_TEXTS[key],
		owesNothing: order.status === 'REJECTED' || order.status === 'CANCELLED',
	};
}
