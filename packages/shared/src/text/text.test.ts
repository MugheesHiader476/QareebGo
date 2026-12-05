import { describe, expect, it } from 'vitest';
import {
	formatCnic,
	isPkMobile,
	maskCnic,
	maskPhone,
	normaliseCnic,
	normalisePkMobile,
} from './identity';
import {
	extractQuantity,
	foldRomanUrdu,
	normaliseText,
	searchKey,
	stripContactInfo,
	toAsciiDigits,
} from './normalise';

describe('normaliseText', () => {
	it('unifies Arabic and Urdu letter forms', () => {
		// Arabic yeh + Arabic kaf typed on an Arabic keyboard → Urdu forms
		expect(normaliseText('كيلا')).toBe('کیلا'); // كيلا → کیلا
		expect(normaliseText('ملائۃ')).toBe('ملائہ');
	});
	it('removes zer/zabar/pesh and tatweel', () => {
		expect(normaliseText('چِینی')).toBe('چینی');
		expect(normaliseText('چـــینی')).toBe('چینی');
	});
	it('lowercases, removes Latin accents and extra spaces', () => {
		expect(normaliseText('  Café   LATTE ')).toBe('cafe latte');
	});
	it('converts Urdu and Arabic-Indic digits', () => {
		expect(toAsciiDigits('۱۲۳ ٤٥٦')).toBe('123 456');
		expect(normaliseText('آٹا ۵ کلو')).toBe('آٹا 5 کلو');
	});
});

describe('Roman Urdu search keys', () => {
	it('different spellings of sugar meet', () => {
		const keys = ['Cheeni', 'chini', 'CHEENEE'].map(searchKey);
		expect(new Set(keys)).toEqual(new Set(['chini']));
	});
	it('folds aa/oo and w/v only in Latin words', () => {
		expect(foldRomanUrdu('aata doodh wala')).toBe('ata dudh vala');
		expect(foldRomanUrdu('دودھ')).toBe('دودھ');
	});
	it('drops punctuation, phone numbers and links', () => {
		expect(searchKey('Dalda!! call 0300-1234567 www.example.com')).toBe('dalda call');
		expect(stripContactInfo('+92 300 1234567 only')).toBe('  only');
	});
	it('removes phone numbers typed in Urdu or Arabic digits too, and keeps other numbers as written', () => {
		// Urdu keyboards type Extended Arabic-Indic digits (U+06F0–U+06F9); some type Arabic-Indic (U+0660–U+0669).
		expect(stripContactInfo('فون ۰۳۰۰۱۲۳۴۵۶۷ کریں')).toBe('فون   کریں');
		expect(stripContactInfo('call ٠٣٠٠-١٢٣٤٥٦٧')).toBe('call  ');
		expect(stripContactInfo('+۹۲ ۳۰۰ ۱۲۳۴۵۶۷')).toBe(' ');
		expect(stripContactInfo('mixed ۰۳00 123۴۵۶۷')).toBe('mixed  ');
		expect(searchKey('چینی ۰۳۰۰۱۲۳۴۵۶۷')).toBe('چینی');
		// Ordinary quantities stay exactly as typed (no digit conversion here).
		expect(stripContactInfo('۲ کلو، قیمت ۱۲۰۰')).toBe('۲ کلو، قیمت ۱۲۰۰');
	});
});

describe('extractQuantity', () => {
	it.each([
		['Dalda 1kg', 'dalda', { value: 1, unit: 'kg' }],
		['Milk Pack 500 ML', 'milk pack', { value: 500, unit: 'ml' }],
		['Eggs 12 pcs', 'eggs', { value: 12, unit: 'pcs' }],
		['Tea 0.5 Kgs', 'tea', { value: 0.5, unit: 'kg' }],
		['Rice 5 kilo bag', 'rice bag', { value: 5, unit: 'kg' }],
	])('%s', (input, name, quantity) => {
		expect(extractQuantity(input)).toEqual({ name, quantity });
	});
	it('returns null quantity when none', () => {
		expect(extractQuantity('Sewing needle')).toEqual({ name: 'sewing needle', quantity: null });
	});
});

describe('Pakistani mobile numbers', () => {
	it.each([
		'03001234567',
		'3001234567',
		'+92 300 1234567',
		'0092-300-1234567',
		'923001234567',
		'(0300) 123-4567',
		'۰۳۰۰۱۲۳۴۵۶۷',
	])('%s → +923001234567', (input) => {
		expect(normalisePkMobile(input)).toBe('+923001234567');
	});
	it.each(['0421234567', '0300123456', '+44 7700 900123', 'abc', '04235761234'])(
		'rejects %s',
		(input) => {
			expect(normalisePkMobile(input)).toBeNull();
			expect(isPkMobile(input)).toBe(false);
		},
	);
	it('masks all but the last 4 digits', () => {
		expect(maskPhone('+923001234567')).toBe('*********4567');
		expect(maskPhone('123')).toBe('****');
	});
});

describe('CNIC', () => {
	it('accepts with or without dashes and formats/masks', () => {
		const cnic = normaliseCnic('35202-1234567-3');
		expect(cnic).toBe('3520212345673');
		expect(formatCnic(cnic as string)).toBe('35202-1234567-3');
		expect(maskCnic(cnic as string)).toBe('35202-*****67-3');
	});
	it.each(['3520212345', '35202-1234567-33', 'abcde-fghijkl-m'])('rejects %s', (input) => {
		expect(normaliseCnic(input)).toBeNull();
	});
});
