import crypto from "node:crypto";
import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from "next/server";
import { db, getTxDb } from "@/db";
import {
	purchases,
	products,
	productBranchStock,
	vendors,
	vendorLedgerTransactions,
	notifications,
} from "@/schema";
import { and, eq, or, sql } from "drizzle-orm";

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
	} catch (error: unknown) {
		console.error("Error fetching purchase bill:", error);
		return NextResponse.json(
			{ success: false, error: error instanceof Error ? error.message : "Failed to fetch purchase bill" },
			{ status: 500 }
		);
	}
}

export async function DELETE(
	req: NextRequest,
	{ params }: { params: Promise<{ id: string }> }
) {
	try {
		const authCheck = await requireAdmin(req);
		if (authCheck.errorResponse) return authCheck.errorResponse;

		const { id } = await params;
		const key = String(id || "").trim();
		if (!key) {
			return NextResponse.json({ success: false, error: "Purchase ID is required" }, { status: 400 });
		}

		const deletedInfo = await getTxDb().transaction(async (tx) => {
			const purchase = await tx.query.purchases.findFirst({
				where: or(eq(purchases.id, key), eq(purchases.invoiceNumber, key)),
				with: { items: true },
			});

			if (!purchase) {
				return null;
			}

			// 1. Reverse stock quantities added by this purchase
			const qtyByProd = new Map<string, number>();
			for (const item of purchase.items || []) {
				if (!item.productId) continue;
				const totalQty = Number(item.quantity || 0) + Number(item.freeQuantity || 0);
				if (totalQty > 0) {
					qtyByProd.set(item.productId, (qtyByProd.get(item.productId) || 0) + totalQty);
				}
			}

			for (const [prodId, qty] of qtyByProd.entries()) {
				await tx
					.update(productBranchStock)
					.set({
						stockQuantity: sql`GREATEST(0, ${productBranchStock.stockQuantity} - ${qty})`,
						updatedAt: new Date(),
					})
					.where(
						and(
							eq(productBranchStock.productId, prodId),
							eq(productBranchStock.branchId, purchase.branchId)
						)
					);

				await tx
					.update(products)
					.set({
						totalStock: sql`GREATEST(0, ${products.totalStock} - ${qty})`,
						updatedAt: new Date(),
					})
					.where(eq(products.id, prodId));
			}

			// 2. Reverse Vendor Khata balance & delete linked ledger transactions
			const netBillAmount = parseFloat(purchase.totalAmount || "0");
			const paidAmount = parseFloat(purchase.paidAmount || "0");
			const netBalanceImpact = Number((netBillAmount - paidAmount).toFixed(2));

			await tx.execute(sql`SELECT id FROM vendors WHERE id = ${purchase.vendorId} FOR UPDATE`);

			await tx
				.delete(vendorLedgerTransactions)
				.where(eq(vendorLedgerTransactions.purchaseId, purchase.id));

			if (netBalanceImpact !== 0) {
				await tx
					.update(vendors)
					.set({
						currentBalance: sql`${vendors.currentBalance} - ${netBalanceImpact.toFixed(2)}::numeric`,
					})
					.where(eq(vendors.id, purchase.vendorId));
			}

			// 3. Delete the purchase (purchase_items cascades)
			await tx.delete(purchases).where(eq(purchases.id, purchase.id));

			await tx.insert(notifications).values({
				id: `NOTIF-${crypto.randomUUID().slice(0, 12)}`,
				title: `Purchase Bill #${purchase.invoiceNumber} Deleted`,
				description: `Deleted purchase from ${purchase.vendorName} (Rs. ${netBillAmount.toLocaleString()}) and reversed stock/Khata [by ${authCheck.user.email}]`,
				notificationType: "orders",
				branchId: purchase.branchId,
				isRead: false,
				isUrgent: false,
				actionUrl: "/dashboard/purchases",
				actionLabel: "View Purchases",
				createdAt: new Date(),
			});

			return {
				id: purchase.id,
				invoiceNumber: purchase.invoiceNumber,
				vendorName: purchase.vendorName,
			};
		});

		if (!deletedInfo) {
			return NextResponse.json({ success: false, error: "Purchase bill not found" }, { status: 404 });
		}

		return NextResponse.json({
			success: true,
			message: `Purchase Bill #${deletedInfo.invoiceNumber} deleted and stock/vendor Khata reversed.`,
			data: deletedInfo,
		});
	} catch (error: unknown) {
		console.error("Error deleting purchase bill:", error);
		return NextResponse.json(
			{ success: false, error: error instanceof Error ? error.message : "Failed to delete purchase bill" },
			{ status: 500 }
		);
	}
}
