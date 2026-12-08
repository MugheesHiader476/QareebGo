/**
 * Server-side password strength check (D-089, owner check 5). Without SMS, the password is the only
 * thing protecting an account, so on top of the shared rules (8–128 chars, small common list) the API
 * refuses passwords that online guessing would try first. Kept on the server so the app bundle stays
 * small; the app shows the server's PASSWORD_WEAK message.
 */

/** Words people build passwords from here; "word + a few digits/symbols" is refused. */
const COMMON_WORDS = new Set([
	'password',
	'passwd',
	'pass',
	'qwerty',
	'welcome',
	'admin',
	'letmein',
	'login',
	'user',
	'test',
	'iloveyou',
	'love',
	'hello',
	'master',
	'monkey',
	'dragon',
	'sunshine',
	'princess',
	'freedom',
	'football',
	'cricket',
	'secret',
	'abc',
	'abcd',
	'abcdef',
	'pakistan',
	'pakistani',
	'zindabad',
	'pakistanzindabad',
	'allah',
	'allahakbar',
	'bismillah',
	'mashallah',
	'inshallah',
	'subhanallah',
	'muhammad',
	'mohammad',
	'muhammed',
	'mohammed',
	'ali',
	'hussain',
	'hassan',
	'fatima',
	'ahmed',
	'ahmad',
	'imran',
	'khan',
	'babar',
	'jhang',
	'lahore',
	'karachi',
	'islamabad',
	'faisalabad',
	'punjab',
	'qareebgo',
	'qareeb',
	'dukan',
	'shop',
	'rider',
	'mobile',
	'android',
	'samsung',
	'jazz',
	'telenor',
	'zong',
	'ufone',
	'easypaisa',
	'jazzcash',
	'mughal',
	'jutt',
	'rajput',
]);

/** Number patterns people use here (786, 92, phone prefixes, years). */
const COMMON_NUMBERS = new Set([
	'786',
	'92',
	'0300',
	'123',
	'1234',
	'12345',
	'007',
	'420',
	'111',
	'000',
]);

const SEQUENCES = [
	'01234567890123456789',
	'98765432109876543210',
	'abcdefghijklmnopqrstuvwxyz',
	'zyxwvutsrqponmlkjihgfedcba',
	'qwertyuiopasdfghjklzxcvbnm',
	'qwertyuiop',
	'asdfghjkl',
	'zxcvbnm',
	'1qaz2wsx3edc4rfv5tgb',
	'qazwsxedcrfvtgb',
	'1q2w3e4r5t6y7u8i9o0p',
];

const isRun = (s: string) => s.length >= 4 && SEQUENCES.some((seq) => seq.includes(s));
const isRepeat = (s: string) => /^(.{1,4})\1+$/.test(s);

/** Why the password is too easy, or null when it is fine. */
export function passwordWeakness(password: string, phoneE164?: string): string | null {
	const lower = password.toLowerCase();
	const compact = lower.replace(/[\s\-_.@!#$%^&*()+=~`'",;:?/\\|[\]{}<>]/g, '');
	if (new Set(compact).size <= 3) return 'Use more different letters or numbers.';
	if (isRepeat(compact) || isRun(compact))
		return 'Do not use a simple pattern like 12345678 or abcabc.';
	if (phoneE164) {
		const digits = password.replace(/\D/g, '');
		const local = phoneE164.replace(/^\+92/, '');
		if (digits.length >= 7 && (`0${local}`.includes(digits) || phoneE164.includes(digits)))
			return 'Do not use your phone number as the password.';
	}
	// "word + digits/symbols", "digits + word", or two common pieces glued together.
	const pieces = compact.match(/[a-z؀-ۿ]+|\d+/g) ?? [];
	const easy = (p: string) =>
		COMMON_WORDS.has(p) ||
		COMMON_NUMBERS.has(p) ||
		isRun(p) ||
		isRepeat(p) ||
		/^(19|20)\d\d$/.test(p) || // a year
		p.length <= 2;
	if (pieces.length > 0 && pieces.every(easy))
		return 'This password is too easy to guess. Add a word only you would use.';
	return null;
}
