import { matchImport } from "@/lib/purchases/match-import"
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
		if (workbook.SheetNames.length === 0) {
			return NextResponse.json({ error: 'Spreadsheet has no sheets.' }, { status: 400 });
		}
		if (workbook.SheetNames.length > 10) {
			return NextResponse.json({ error: 'Spreadsheet exceeds the maximum limit of 10 sheets.' }, { status: 413 });
		}

		// Item lines and the totals block often live on different sheets, so read
		// every sheet and keep the one with the most line items as the bill.
		const sheetResults = workbook.SheetNames.map((name) => {
			const worksheet = workbook.Sheets[name];
			const matrix = XLSX.utils
				.sheet_to_json<unknown[]>(worksheet, { header: 1, defval: '' })
				.map((row) => (Array.isArray(row) ? row.slice(0, 64) : []));
			return parseExcelMatrix(matrix);
		});

		const parsed = sheetResults.reduce((best, current) =>
			current.items.length > best.items.length ? current : best
		);

		for (const other of sheetResults) {
			if (other === parsed) continue;
			if (parsed.grossTotal === undefined && other.grossTotal !== undefined) parsed.grossTotal = other.grossTotal;
			if (parsed.netTotal === undefined && other.netTotal !== undefined) parsed.netTotal = other.netTotal;
			if (parsed.discountAmount === undefined && other.discountAmount !== undefined)
				parsed.discountAmount = other.discountAmount;
			if (parsed.discountPercent === undefined && other.discountPercent !== undefined)
				parsed.discountPercent = other.discountPercent;
			if (parsed.biltyAmount === undefined && other.biltyAmount !== undefined) parsed.biltyAmount = other.biltyAmount;
			if (!parsed.invoiceNumber && other.invoiceNumber) parsed.invoiceNumber = other.invoiceNumber;
			if (!parsed.purchaseDate && other.purchaseDate) parsed.purchaseDate = other.purchaseDate;
			if (!parsed.remarks && other.remarks) parsed.remarks = other.remarks;
		}

		// Recompute the discount once all sheets have been merged
		if (parsed.grossTotal && parsed.discountAmount && parsed.grossTotal > 0) {
			parsed.discountPercent = Number(((parsed.discountAmount / parsed.grossTotal) * 100).toFixed(2));
		}

		return NextResponse.json({
			success: true,
			fileName: file.name,
			parsed, matches: await matchImport(parsed.items),
		});
	} catch (err) {
		console.error('Failed to parse purchase spreadsheet:', err);
		return NextResponse.json(
			{ error: 'Failed to parse spreadsheet. Please verify the file is valid.' },
			{ status: 500 }
		);
	}
}
