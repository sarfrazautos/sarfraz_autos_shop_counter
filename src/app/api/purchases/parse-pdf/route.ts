import { matchImport } from "@/lib/purchases/match-import"
import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { extractText, getDocumentProxy } from 'unpdf';
import { parsePdfBillText } from '@/lib/purchases/bill-parser';
import { checkRateLimit, isPdfMagic } from '@/lib/security/upload-guards';

export const maxDuration = 30;

const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_PDF_PAGES = 30;

export async function POST(req: NextRequest) {
	try {
		const authCheck = await requireAdmin(req);
		if (authCheck.errorResponse) return authCheck.errorResponse;

		if (!checkRateLimit(`parse-pdf:${authCheck.user.email}`, 20, 10 * 60 * 1000)) {
			return NextResponse.json(
				{ error: 'Too many PDF parse requests. Please wait a few minutes.' },
				{ status: 429 }
			);
		}

		const formData = await req.formData();
		const file = formData.get('file');

		if (!file || !(file instanceof File)) {
			return NextResponse.json({ error: 'No PDF file uploaded' }, { status: 400 });
		}

		if (file.size <= 0 || file.size > MAX_PDF_BYTES) {
			return NextResponse.json(
				{ error: 'PDF size must be between 1 byte and 10 MB.' },
				{ status: 413 }
			);
		}

		if (file.type && file.type.toLowerCase() !== 'application/pdf') {
			return NextResponse.json(
				{ error: 'Unsupported media type. Only PDF files are allowed.' },
				{ status: 415 }
			);
		}

		const bytes = new Uint8Array(await file.arrayBuffer());
		if (!isPdfMagic(bytes)) {
			return NextResponse.json(
				{ error: 'Invalid PDF file signature.' },
				{ status: 415 }
			);
		}

		const pdf = await getDocumentProxy(bytes);
		let text = '';
		try {
			if (pdf.numPages > MAX_PDF_PAGES) {
				return NextResponse.json(
					{ error: `PDF exceeds the maximum limit of ${MAX_PDF_PAGES} pages.` },
					{ status: 413 }
				);
			}
			const extracted = await extractText(pdf, { mergePages: true });
			text = extracted.text || '';
		} finally {
			const destroyable = pdf as { destroy?: () => Promise<void> };
			if (typeof destroyable.destroy === 'function') {
				await destroyable.destroy();
			}
		}

		if (text.length > 2_000_000) {
			return NextResponse.json(
				{ error: 'PDF text content exceeds the maximum allowed size.' },
				{ status: 413 }
			);
		}

		if (!text || !text.trim()) {
			return NextResponse.json(
				{
					error:
						'Could not extract text from this PDF (it may be a scanned image). Please upload a text-based PDF or Excel file.',
				},
				{ status: 422 }
			);
		}

		const parsed = parsePdfBillText(text);

		return NextResponse.json({
			success: true,
			fileName: file.name,
			parsed, matches: await matchImport(parsed.items),
		});
	} catch (err) {
		console.error('Failed to parse purchase PDF:', err);
		return NextResponse.json(
			{ error: 'Failed to parse PDF file. Please verify the file is valid.' },
			{ status: 500 }
		);
	}
}
