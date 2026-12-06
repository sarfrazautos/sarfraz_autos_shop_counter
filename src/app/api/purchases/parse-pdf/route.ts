import { NextRequest, NextResponse } from "next/server";
import { extractText, getDocumentProxy } from "unpdf";
import { parsePdfBillText } from "@/lib/purchases/bill-parser";

export async function POST(req: NextRequest) {
	try {
		const formData = await req.formData();
		const file = formData.get("file");

		if (!file || !(file instanceof File)) {
			return NextResponse.json({ error: "No PDF file uploaded" }, { status: 400 });
		}

		const arrayBuffer = await file.arrayBuffer();
		const pdf = await getDocumentProxy(new Uint8Array(arrayBuffer));
		const { text } = await extractText(pdf, { mergePages: true });

		if (!text || !text.trim()) {
			return NextResponse.json(
				{
					error:
						"Could not extract text from this PDF (it may be a scanned image). Please upload a text-based PDF or Excel file.",
				},
				{ status: 422 }
			);
		}

		const parsed = parsePdfBillText(text);

		return NextResponse.json({
			success: true,
			fileName: file.name,
			parsed,
		});
	} catch (err: any) {
		console.error("Failed to parse purchase PDF:", err);
		return NextResponse.json(
			{ error: err?.message || "Failed to parse PDF file" },
			{ status: 500 }
		);
	}
}
