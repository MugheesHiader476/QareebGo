/**
 * Small RFC-4180 CSV reader for staff imports (master catalog, task 2.9/2.10). Handles quoted
 * fields, doubled quotes, commas and new lines inside quotes, CRLF, and a UTF-8 BOM (Excel).
 */
export function parseCsv(text: string): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let field = '';
	let quoted = false;
	const input = text.replace(/^\uFEFF/, '');
	for (let i = 0; i < input.length; i += 1) {
		const ch = input[i] as string;
		if (quoted) {
			if (ch === '"' && input[i + 1] === '"') {
				field += '"';
				i += 1;
			} else if (ch === '"') {
				quoted = false;
			} else {
				field += ch;
			}
		} else if (ch === '"' && field === '') {
			quoted = true;
		} else if (ch === ',') {
			row.push(field);
			field = '';
		} else if (ch === '\n' || ch === '\r') {
			if (ch === '\r' && input[i + 1] === '\n') i += 1;
			row.push(field);
			rows.push(row);
			row = [];
			field = '';
		} else {
			field += ch;
		}
	}
	if (field !== '' || row.length) {
		row.push(field);
		rows.push(row);
	}
	return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

/** First row = headers; returns one object per data row with empty cells left out. */
export function csvToRecords(text: string): Record<string, string>[] {
	const [header, ...rows] = parseCsv(text);
	if (!header) return [];
	const keys = header.map((h) => h.trim());
	return rows.map((cells) =>
		Object.fromEntries(
			keys
				.map((key, i) => [key, (cells[i] ?? '').trim()] as const)
				.filter(([key, value]) => key !== '' && value !== ''),
		),
	);
}

/**
 * One CSV cell for reports. Quotes when needed, and neutralises spreadsheet formulas: a cell
 * starting with = + - @ (or tab/CR) gets a leading apostrophe, so a shop named "=HYPERLINK(…)"
 * cannot run in staff's Excel (CSV injection).
 */
export function csvCell(value: string | number | null | undefined): string {
	if (value === null || value === undefined) return '';
	let text = String(value);
	if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
	return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(rows: readonly (readonly (string | number | null | undefined)[])[]): string {
	return `${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}
