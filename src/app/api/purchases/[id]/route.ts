import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { purchases } from "@/schema";
import { eq, or } from "drizzle-orm";

export async function GET(
	_req: NextRequest,
	{ params }: { params: Promise<{ id: string }> }
) {
	try {
    const authCheck = await requireAdmin();
    if (authCheck.errorResponse) return authCheck.errorResponse;

		const { id } = await params;
		const key = String(id || "").trim();
		if (!key) {
			return NextResponse.json({ success: false, error: "Purchase ID is required" }, { status: 400 });
		}

		const purchase = await db.query.purchases.findFirst({
			where: or(eq(purchases.id, key), eq(purchases.invoiceNumber, key)),
			with: {
				items: true,
				branch: true,
			},
		});

		if (!purchase) {
			return NextResponse.json({ success: false, error: "Purchase bill not found" }, { status: 404 });
		}

		const formatted = {
			id: purchase.id,
			invoiceNumber: purchase.invoiceNumber,
			vendorId: purchase.vendorId,
			vendorName: purchase.vendorName,
			branchId: purchase.branchId,
			branchName: purchase.branch?.name || purchase.branchId,
			branchShortName: purchase.branch?.shortName || purchase.branchId,
			subtotalAmount: parseFloat(purchase.subtotalAmount || purchase.totalAmount || "0"),
			discountMode: purchase.discountMode || "percent",
			discountAmount: parseFloat(purchase.discountAmount || "0"),
			totalAmount: parseFloat(purchase.totalAmount || "0"),
			paidAmount: parseFloat(purchase.paidAmount || "0"),
			balanceDue: parseFloat(purchase.balanceDue || "0"),
			paymentStatus: purchase.paymentStatus,
			billAttachmentUrl: purchase.billAttachmentUrl,
			remarks: purchase.remarks,
			purchaseDate: purchase.purchaseDate,
			createdAt: purchase.createdAt,
			items: (purchase.items || []).map((it) => ({
				id: it.id,
				productId: it.productId,
				productName: it.productName,
				sku: it.sku,
				bikeModel: it.bikeModel,
				purchaseRate: parseFloat(it.purchaseRate || "0"),
				quantity: it.quantity,
				freeQuantity: it.freeQuantity,
				isNetScheme: it.isNetScheme,
				schemeNote: it.schemeNote,
				lineTotal: parseFloat(it.lineTotal || "0"),
			})),
		};

		return NextResponse.json({ success: true, data: formatted });
	} catch (error: any) {
		console.error("Error fetching purchase bill:", error);
		return NextResponse.json(
			{ success: false, error: error.message || "Failed to fetch purchase bill" },
			{ status: 500 }
		);
	}
}
