import { describe, expect, it } from 'vitest';
import { csvToRecords, parseCsv } from './csv';

describe('CSV import', () => {
	it('reads quoted fields, doubled quotes, commas and line breaks inside quotes', () => {
		const text = '\uFEFFa,b,c\r\n"x, y","say ""hi""","line\nbreak"\n1,,3\n\n';
		expect(parseCsv(text)).toEqual([
			['a', 'b', 'c'],
			['x, y', 'say "hi"', 'line\nbreak'],
			['1', '', '3'],
		]);
	});

	it('turns rows into records keyed by the header, skipping empty cells', () => {
		expect(csvToRecords('nameEn, brand ,barcode\nDalda 1kg,Dalda,\nSurf,,8961234567890')).toEqual([
			{ nameEn: 'Dalda 1kg', brand: 'Dalda' },
			{ nameEn: 'Surf', barcode: '8961234567890' },
		]);
		expect(csvToRecords('')).toEqual([]);
	});

	it('keeps Urdu text and a last line without a newline', () => {
		expect(parseCsv('ur\nچینی')).toEqual([['ur'], ['چینی']]);
	});
});
