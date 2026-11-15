/**
 * Pakistani phone number and CNIC helpers (docs/plan/05-auth-and-identity.md).
 * R1 accepts Pakistani mobile numbers only: +92 3XX XXXXXXX.
 */
import { toAsciiDigits } from './normalise';

const PK_MOBILE_E164 = /^\+923\d{9}$/;

/**
 * Normalises a Pakistani mobile number to E.164 (`+923001234567`), or returns null if invalid.
 * Accepts 03001234567, 3001234567, +92 300 1234567, 0092-300-1234567, Urdu digits.
 */
export function normalisePkMobile(input: string): string | null {
	let digits = toAsciiDigits(input).replace(/[\s\-().]/g, '');
	if (digits.startsWith('+92')) digits = digits.slice(3);
	else if (digits.startsWith('0092')) digits = digits.slice(4);
	else if (digits.startsWith('92') && digits.length === 12) digits = digits.slice(2);
	else if (digits.startsWith('0')) digits = digits.slice(1);
	const e164 = `+92${digits}`;
	return PK_MOBILE_E164.test(e164) ? e164 : null;
}

export const isPkMobile = (input: string): boolean => normalisePkMobile(input) !== null;

/** Shows only the last 4 digits — for logs and admin screens (CLAUDE.md rule 6). */
export function maskPhone(e164: string): string {
	return e164.length > 4 ? `${'*'.repeat(e164.length - 4)}${e164.slice(-4)}` : '****';
}

/** CNIC as 13 digits (no dashes), or null if it is not 13 digits. */
export function normaliseCnic(input: string): string | null {
	const digits = toAsciiDigits(input).replace(/[\s-]/g, '');
	return /^\d{13}$/.test(digits) ? digits : null;
}

/** 3520212345673 → 35202-1234567-3 */
export function formatCnic(cnic13: string): string {
	return `${cnic13.slice(0, 5)}-${cnic13.slice(5, 12)}-${cnic13.slice(12)}`;
}

/** 3520212345673 → 35202-*****67-3 (admin default view; full number only on audited reveal). */
export function maskCnic(cnic13: string): string {
	return `${cnic13.slice(0, 5)}-*****${cnic13.slice(10, 12)}-${cnic13.slice(12)}`;
}
