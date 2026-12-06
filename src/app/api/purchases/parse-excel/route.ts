import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import { parseExcelMatrix } from '@/lib/purchases/bill-parser';
import { checkRateLimit, isSpreadsheetMagic } from '@/lib/security/upload-guards';

export const maxDuration = 30;

const MAX_SPREADSHEET_BYTES = 8 * 1024 * 1024; // 8 MB
const MAX_ROWS = 5000;

export async function POST(req: NextRequest) {
	try {
		const authCheck = await requireAdmin(req);
		if (authCheck.errorResponse) return authCheck.errorResponse;

		if (!checkRateLimit(`parse-excel:${authCheck.user.email}`, 20, 10 * 60 * 1000)) {
			return NextResponse.json(
				{ error: 'Too many spreadsheet parse requests. Please wait a few minutes.' },
				{ status: 429 }
			);
		}

		const formData = await req.formData();
		const file = formData.get('file');

		if (!file || !(file instanceof File)) {
			return NextResponse.json({ error: 'No spreadsheet file uploaded' }, { status: 400 });
		}

		if (file.size <= 0 || file.size > MAX_SPREADSHEET_BYTES) {
			return NextResponse.json(
				{ error: 'Spreadsheet size must be between 1 byte and 8 MB.' },
				{ status: 413 }
			);
		}

		const lowerName = (file.name || '').toLowerCase();
		const ext = lowerName.endsWith('.xlsx')
			? '.xlsx'
			: lowerName.endsWith('.xls')
			? '.xls'
			: lowerName.endsWith('.csv')
			? '.csv'
			: '';

		if (!ext) {
			return NextResponse.json(
				{ error: 'Unsupported file type. Only .xlsx, .xls, and .csv files are allowed.' },
				{ status: 415 }
			);
		}

		const bytes = new Uint8Array(await file.arrayBuffer());
		if (!isSpreadsheetMagic(bytes, ext)) {
			return NextResponse.json(
				{ error: 'Spreadsheet file signature does not match extension.' },
				{ status: 415 }
			);
		}

		const workbook = XLSX.read(bytes, { type: 'array', sheetRows: MAX_ROWS });
		const sheetName = workbook.SheetNames[0];
		if (!sheetName) {
			return NextResponse.json({ error: 'Spreadsheet has no sheets.' }, { status: 400 });
		}

		const worksheet = workbook.Sheets[sheetName];
		const matrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, { header: 1, defval: '' });
		const parsed = parseExcelMatrix(matrix);

		return NextResponse.json({
			success: true,
			fileName: file.name,
			parsed,
		});
	} catch (err) {
		console.error('Failed to parse purchase spreadsheet:', err);
		return NextResponse.json(
			{ error: 'Failed to parse spreadsheet. Please verify the file is valid.' },
			{ status: 500 }
		);
	}
}
