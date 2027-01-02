import { amountIssue } from "@/lib/payment-checks";
import { financialChange } from '@/lib/financial-history';
import { checkOpenDays, ClosedDay } from '@/lib/security/idempotency';
import { SHOP_LABEL } from '@/lib/branch-config';
import { bankTransactions } from "@/schema";
import { rebuildBankAccountBalance } from "@/lib/bank-ledger";
import crypto from "node:crypto";
import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from "next/server";
import { db, getTxDb } from "@/db";
import {
	purchases,
	purchaseItems,
	products,
	branches,
	vendors,
	vendorLedgerTransactions,
	notifications,
} from "@/schema";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { parseBackDateInput } from "@/lib/date-utils";
import { rebuildVendorLedgerBalances } from "@/lib/vendors/recalculate-vendor-ledger";

class PurchaseConflict extends Error {}

const patchPurchaseSchema = z.object({
	vendorId: z.string().trim().min(1, "Vendor is required").max(50),
	invoiceNumber: z.string().trim().min(1, "Invoice / Bill # is required").max(100),
	purchaseDate: z.string().trim().max(30).nullable().optional(),
	branchId: z.string().trim().min(1).max(50).default("main"),
	paidAmount: z.coerce.number().finite().min(0).max(100_000_000).default(0),
	discountMode: z.enum(["percent", "fixed"]).default("percent"),
	discountInput: z.coerce.number().finite().min(0).max(100_000_000).default(0),
	discountAmount: z.coerce.number().finite().min(0).max(100_000_000).optional(),
	remarks: z.string().trim().max(1000).nullable().optional(),
	items: z
		.array(
			z.object({
				productId: z.string().trim().min(1).max(50),
				productName: z.string().trim().max(255).optional(),
				sku: z.string().trim().max(100).optional(),
				bikeModel: z.string().trim().max(100).optional(),
				purchaseRate: z.coerce.number().finite().min(0).max(10_000_000),
				quantity: z.coerce.number().int().min(1).max(1_000_000),
				freeQuantity: z.coerce.number().int().min(0).max(1_000_000).default(0),
				isNetScheme: z.boolean().default(false),
				isFixedRate: z.boolean().default(false),
				schemeNote: z.string().trim().max(255).nullable().optional(),
			})
		)
		.min(1, "At least 1 item is required")
		.max(500),
});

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
			branchName: SHOP_LABEL,
			branchShortName: SHOP_LABEL,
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
				isFixedRate: Boolean((it as { isFixedRate?: boolean }).isFixedRate),
				schemeNote: it.schemeNote,
				lineTotal: parseFloat(it.lineTotal || "0"),
			})),
		};

		return NextResponse.json({ success: true, data: formatted });
	} catch (error: unknown) {
		if (error instanceof PurchaseConflict) return NextResponse.json({ success: false, error: error.message }, { status: 409 });
		console.error("Error fetching purchase bill:", error);
		return NextResponse.json(
			{ success: false, error: "Failed to fetch purchase bill" },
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

		const deletedInfo = await financialChange('Purchase', key, authCheck.user.email, async (tx) => {
			await tx.select({ id: purchases.id }).from(purchases)
				.where(or(eq(purchases.id, key), eq(purchases.invoiceNumber, key))).for("update");
			const purchase = await tx.query.purchases.findFirst({
				where: or(eq(purchases.id, key), eq(purchases.invoiceNumber, key)),
				with: { items: true },
			});

			if (!purchase) {
				return null;
			}

			await checkOpenDays(tx, purchase.purchaseDate);
			if (Number(purchase.paidAmount) > 0 || await tx.query.vendorLedgerTransactions.findFirst({
				where: and(eq(vendorLedgerTransactions.purchaseId, purchase.id), eq(vendorLedgerTransactions.transactionType, "PAYMENT")),
			})) throw new PurchaseConflict("This bill has a payment. Resolve the payment before deleting the bill.");

			// 1. Reverse stock quantities added by this purchase
			const qtyByProd = new Map<string, number>();
			for (const item of purchase.items || []) {
				if (!item.productId) continue;
				const totalQty = Number(item.quantity || 0) + Number(item.freeQuantity || 0);
				if (totalQty > 0) {
					qtyByProd.set(item.productId, (qtyByProd.get(item.productId) || 0) + totalQty);
				}
			}

			await tx.execute(sql`select fifo_undo_purchase(${purchase.id})`);
			for (const [prodId, qty] of qtyByProd.entries()) {
				const updatedProdRows = await tx
					.update(products)
					.set({
						totalStock: sql`${products.totalStock} - ${qty}`,
						updatedAt: new Date(),
					})
					.where(eq(products.id, prodId))
					.returning({ totalStock: products.totalStock, lowStockThreshold: products.lowStockThreshold });

				if (updatedProdRows[0]) {
					const nextTotal = updatedProdRows[0].totalStock;
					await tx
						.update(products)
						.set({
							status:
								nextTotal <= 0
									? 'Out of Stock'
									: nextTotal <= updatedProdRows[0].lowStockThreshold
									? 'Low Stock'
									: 'In Stock',
						})
						.where(eq(products.id, prodId));
				}
			}

			// 2. Reverse Vendor Khata balance & delete linked ledger transactions
			const netBillAmount = parseFloat(purchase.totalAmount || "0");
			const paidAmount = parseFloat(purchase.paidAmount || "0");
			const netBalanceImpact = Number((netBillAmount - paidAmount).toFixed(2));

			await tx.execute(sql`SELECT id FROM vendors WHERE id = ${purchase.vendorId} FOR UPDATE`);

			await tx
				.delete(vendorLedgerTransactions)
				.where(
					and(
						eq(vendorLedgerTransactions.purchaseId, purchase.id),
						sql`(${vendorLedgerTransactions.referenceNumber} = ${purchase.invoiceNumber} OR ${vendorLedgerTransactions.referenceNumber} = ${`PAY-${purchase.invoiceNumber}`})`
					)
				);

			await rebuildVendorLedgerBalances(tx, purchase.vendorId);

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
	  if (error instanceof ClosedDay) return error.response();
		if (error instanceof PurchaseConflict) return NextResponse.json({ success: false, error: error.message }, { status: 409 });
		console.error("Error deleting purchase bill:", error);
		return NextResponse.json(
			{ success: false, error: "Failed to delete purchase bill" },
			{ status: 500 }
		);
	}
}

export async function PATCH(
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

		const body = await req.json();
		const parsed = patchPurchaseSchema.safeParse(body);
		if (!parsed.success) {
			return NextResponse.json(
				{ success: false, error: parsed.error.issues[0]?.message || "Invalid purchase edit payload" },
				{ status: 400 }
			);
		}

		const {
			vendorId,
			invoiceNumber,
			purchaseDate,

			paidAmount,
			discountMode,
			discountInput,
			discountAmount,
			remarks,
			items,
		} = parsed.data;

		const branchId = 'main';
		const [vendorRecord, branchRecord] = await Promise.all([
			db.query.vendors.findFirst({ where: eq(vendors.id, vendorId) }),
			db.query.branches.findFirst({ where: eq(branches.id, branchId) }),
		]);

		if (!vendorRecord) {
			return NextResponse.json({ success: false, error: "Selected vendor not found" }, { status: 404 });
		}
		if (!branchRecord) {
			return NextResponse.json({ success: false, error: "Selected branch not found" }, { status: 404 });
		}

		const newProdIds = Array.from(new Set(items.map((it) => it.productId)));
		const catalogProducts = await db.select().from(products).where(inArray(products.id, newProdIds));
		const prodMap = new Map(catalogProducts.map((p) => [p.id, p]));
		for (const pid of newProdIds) {
			if (!prodMap.has(pid)) {
				return NextResponse.json({ success: false, error: `Unknown product ID: ${pid}` }, { status: 400 });
			}
		}

		let subtotal = 0;
		let discountableSubtotal = 0;
		const newStockAgg = new Map<
			string,
			{ totalQty: number; billAmount: number; discountableBillAmount: number; latestRate: string }
		>();
		const newItemRows = items.map((it, idx) => {
			const prod = prodMap.get(it.productId)!;
			const rate = Number(it.purchaseRate.toFixed(2));
			const qty = Math.round(it.quantity);
			const freeQty = Math.round(it.freeQuantity || 0);
			const lineTotal = Number((rate * qty).toFixed(2));
			subtotal = Number((subtotal + lineTotal).toFixed(2));
			const itemFixed = Boolean(it.isFixedRate);
			if (!itemFixed) {
				discountableSubtotal = Number((discountableSubtotal + lineTotal).toFixed(2));
			}

			const prevAgg = newStockAgg.get(prod.id);
			newStockAgg.set(prod.id, {
				totalQty: (prevAgg?.totalQty || 0) + qty + freeQty,
				billAmount: (prevAgg?.billAmount || 0) + lineTotal,
				discountableBillAmount: (prevAgg?.discountableBillAmount || 0) + (itemFixed ? 0 : lineTotal),
				latestRate: rate.toFixed(2),
			});

			return {
				id: `PI-${crypto.randomUUID().slice(0, 10)}-${idx + 1}`,
				productId: prod.id,
				productName: prod.name,
				sku: prod.sku,
				bikeModel: prod.bikeModel,
				purchaseRate: rate.toFixed(2),
				quantity: qty,
				freeQuantity: freeQty,
				isNetScheme: Boolean(it.isNetScheme),
				isFixedRate: itemFixed,
				schemeNote: it.schemeNote?.trim() || null,
				lineTotal: lineTotal.toFixed(2),
			};
		});

		if (discountMode === "percent" && discountInput > 100) {
			return NextResponse.json(
				{ success: false, error: "Discount percentage cannot exceed 100%." },
				{ status: 400 }
			);
		}
		const rawComputedDiscount =
			discountMode === "percent"
				? Number(((discountableSubtotal * Math.max(0, discountInput)) / 100).toFixed(2))
				: discountAmount !== undefined
				? Math.max(0, Number(discountAmount.toFixed(2)))
				: Math.max(0, Number(discountInput.toFixed(2)));
		if (rawComputedDiscount > subtotal) {
			return NextResponse.json(
				{ success: false, error: "Discount amount cannot exceed bill subtotal." },
				{ status: 400 }
			);
		}
		const computedDiscount = rawComputedDiscount;

		const netTotal = Math.max(0, Number((subtotal - computedDiscount).toFixed(2)));
		if (paidAmount && amountIssue(paidAmount))
			return NextResponse.json({ success: false, error: amountIssue(paidAmount) }, { status: 400 });
		const cleanPaid = Math.max(0, Number(paidAmount.toFixed(2)));
		if (cleanPaid > netTotal) {
			return NextResponse.json(
				{
					success: false,
					error: `Paid amount (Rs. ${cleanPaid.toLocaleString()}) cannot exceed the edited bill net total (Rs. ${netTotal.toLocaleString()}).`,
				},
				{ status: 400 }
			);
		}
		const balanceDue = Math.max(0, Number((netTotal - cleanPaid).toFixed(2)));
		const paymentStatus = cleanPaid >= netTotal ? "Paid" : cleanPaid > 0 ? "Partial" : "Unpaid";
		const effectiveDate = parseBackDateInput(purchaseDate);

		const updated = await financialChange('Purchase', key, authCheck.user.email, async (tx) => {
			await tx.select({ id: purchases.id }).from(purchases)
				.where(or(eq(purchases.id, key), eq(purchases.invoiceNumber, key))).for("update");
			const existing = await tx.query.purchases.findFirst({
				where: or(eq(purchases.id, key), eq(purchases.invoiceNumber, key)),
				with: { items: true },
			});
			if (!existing) return null;
			await checkOpenDays(tx, existing.purchaseDate, effectiveDate);

			const payments = await tx.query.vendorLedgerTransactions.findMany({
				where: and(eq(vendorLedgerTransactions.purchaseId, existing.id), eq(vendorLedgerTransactions.transactionType, "PAYMENT")),
			});
			const payment = payments[0];
			if (payments.length > 1 || Number(payment?.amount ?? 0) !== Number(existing.paidAmount) ||
				(payment && (payment.referenceNumber !== "PAY-" + existing.invoiceNumber ||
				!["Cash", "Online / Bank"].includes(payment.paymentMode) || vendorId !== existing.vendorId))) {
				throw new PurchaseConflict("Check the original payment and supplier before changing this bill.");
			}
			const paymentId = payment?.id ?? "VTX-" + crypto.randomUUID().slice(0, 12);
			const links = payment ? await tx.query.bankTransactions.findMany({
				where: eq(bankTransactions.referenceId, payment.id),
			}) : [];
			if (payment?.paymentMode === "Online / Bank") {
				const bank = links[0];
				if (links.length !== 1 || Number(bank.outflowAmount) !== Number(payment.amount) || !cleanPaid)
					throw new PurchaseConflict("Check the original bank withdrawal before removing or changing this payment.");
				await tx.update(bankTransactions).set({
					outflowAmount: cleanPaid.toFixed(2), transactionDate: effectiveDate,
					voucherNumber: "PAY-" + invoiceNumber, description: "Corrected purchase payment #" + invoiceNumber,
				}).where(eq(bankTransactions.id, bank.id));
				await rebuildBankAccountBalance(tx, bank.bankAccountId);
			} else if (links.length) throw new PurchaseConflict("Check the payment method against the bank withdrawal.");

			// 1. Reverse old stock from existing.branchId
			const oldQtyByProd = new Map<string, number>();
			for (const oldIt of existing.items || []) {
				if (!oldIt.productId) continue;
				const q = Number(oldIt.quantity || 0) + Number(oldIt.freeQuantity || 0);
				if (q > 0) oldQtyByProd.set(oldIt.productId, (oldQtyByProd.get(oldIt.productId) || 0) + q);
			}
			await tx.execute(sql`select fifo_undo_purchase(${existing.id})`);
			for (const [pid, q] of oldQtyByProd.entries()) {
				await tx
					.update(products)
					.set({
						totalStock: sql`${products.totalStock} - ${q}`,
						updatedAt: new Date(),
					})
					.where(eq(products.id, pid));
			}

			for (const [pid, agg] of newStockAgg.entries()) {
				const billDiscountRatio =
					discountMode === "percent"
						? discountableSubtotal > 0
							? computedDiscount / discountableSubtotal
							: 0
						: subtotal > 0
						? computedDiscount / subtotal
						: 0;
				const productDiscount =
					discountMode === "percent"
						? agg.discountableBillAmount * billDiscountRatio
						: agg.billAmount * billDiscountRatio;
				const netPaidForProduct = Math.max(0, agg.billAmount - productDiscount);
				for (const item of newItemRows.filter(row => row.productId === pid)) {
					const discount = discountMode === "percent" && item.isFixedRate ? 0 : billDiscountRatio;
					const qty = item.quantity + item.freeQuantity;
					const cost = Number(item.lineTotal) * (1-discount) / qty;
					await tx.execute(sql`select fifo_move(${pid},${existing.id},${item.id},${qty},${cost})`);
				}
				const effectiveLandedCost = Number(
					(agg.totalQty > 0 && agg.billAmount > 0
						? netPaidForProduct / agg.totalQty
						: Number(agg.latestRate)
					).toFixed(2)
				).toFixed(2);

				const updatedProd = await tx
					.update(products)
					.set({
						totalStock: sql`${products.totalStock} + ${agg.totalQty}`,
						costPrice: effectiveLandedCost,
						updatedAt: new Date(),
					})
					.where(eq(products.id, pid))
					.returning({ totalStock: products.totalStock, lowStockThreshold: products.lowStockThreshold });

				if (updatedProd[0]) {
					const nextTotal = updatedProd[0].totalStock;
					await tx
						.update(products)
						.set({
							status:
								nextTotal <= 0
									? 'Out of Stock'
									: nextTotal <= updatedProd[0].lowStockThreshold
									? 'Low Stock'
									: 'In Stock',
						})
						.where(eq(products.id, pid));
				}
			}

			// 3. Adjust Vendor Khata (supports transferring between vendors)
			const oldNetImpact = Number(
				(parseFloat(existing.totalAmount || "0") - parseFloat(existing.paidAmount || "0")).toFixed(2)
			);
			const newNetImpact = Number((netTotal - cleanPaid).toFixed(2));

			await tx
				.delete(vendorLedgerTransactions)
				.where(
					and(
						eq(vendorLedgerTransactions.purchaseId, existing.id),
						sql`(${vendorLedgerTransactions.referenceNumber} = ${existing.invoiceNumber} OR ${vendorLedgerTransactions.referenceNumber} = ${`PAY-${existing.invoiceNumber}`})`
					)
				);

			if (existing.vendorId === vendorId) {
				await tx.execute(sql`SELECT id FROM vendors WHERE id = ${vendorId} FOR UPDATE`);
				const delta = Number((newNetImpact - oldNetImpact).toFixed(2));
				const updVendor = await tx
					.update(vendors)
					.set({
						currentBalance: sql`${vendors.currentBalance} + ${delta.toFixed(2)}::numeric`,
					})
					.where(eq(vendors.id, vendorId))
					.returning({ currentBalance: vendors.currentBalance });
				const postBal = parseFloat(updVendor[0]?.currentBalance || "0");
				const balAfterBill = Number((postBal + cleanPaid).toFixed(2));

				await tx.insert(vendorLedgerTransactions).values({
					id: `VTX-${crypto.randomUUID().slice(0, 12)}`,
					vendorId,
					purchaseId: existing.id,
					transactionType: "BILL",
					amount: netTotal.toFixed(2),
					balanceAfter: balAfterBill.toFixed(2),
					paymentMode: "On Bill Credit",
					referenceNumber: invoiceNumber,
					proofAttachmentUrl: existing.billAttachmentUrl || null,
					description: `Purchase Bill #${invoiceNumber} (Edited, ${newItemRows.length} items) [by ${authCheck.user.email}]`,
					transactionDate: effectiveDate,
				});
				if (cleanPaid > 0) {
					await tx.insert(vendorLedgerTransactions).values({
						id: paymentId,
						vendorId,
						purchaseId: existing.id,
						transactionType: "PAYMENT",
						amount: cleanPaid.toFixed(2),
						balanceAfter: postBal.toFixed(2),
						paymentMode: payment?.paymentMode ?? "Cash",
						referenceNumber: `PAY-${invoiceNumber}`,
						proofAttachmentUrl: null,
						description: `Payment against Bill #${invoiceNumber} [by ${authCheck.user.email}]`,
						transactionDate: effectiveDate,
					});
				}
			} else {
				const lockOrder = [existing.vendorId, vendorId].sort();
				for (const vid of lockOrder) {
					await tx.execute(sql`SELECT id FROM vendors WHERE id = ${vid} FOR UPDATE`);
				}

				if (oldNetImpact !== 0) {
					await tx
						.update(vendors)
						.set({
							currentBalance: sql`${vendors.currentBalance} - ${oldNetImpact.toFixed(2)}::numeric`,
						})
						.where(eq(vendors.id, existing.vendorId));
				}

				const updNewVendor = await tx
					.update(vendors)
					.set({
						currentBalance: sql`${vendors.currentBalance} + ${newNetImpact.toFixed(2)}::numeric`,
					})
					.where(eq(vendors.id, vendorId))
					.returning({ currentBalance: vendors.currentBalance });
				const postBal = parseFloat(updNewVendor[0]?.currentBalance || "0");
				const balAfterBill = Number((postBal + cleanPaid).toFixed(2));

				await tx.insert(vendorLedgerTransactions).values({
					id: `VTX-${crypto.randomUUID().slice(0, 12)}`,
					vendorId,
					purchaseId: existing.id,
					transactionType: "BILL",
					amount: netTotal.toFixed(2),
					balanceAfter: balAfterBill.toFixed(2),
					paymentMode: "On Bill Credit",
					referenceNumber: invoiceNumber,
					proofAttachmentUrl: existing.billAttachmentUrl || null,
					description: `Purchase Bill #${invoiceNumber} (Transferred from ${existing.vendorName}) [by ${authCheck.user.email}]`,
					transactionDate: effectiveDate,
				});
				if (cleanPaid > 0) {
					await tx.insert(vendorLedgerTransactions).values({
						id: paymentId,
						vendorId,
						purchaseId: existing.id,
						transactionType: "PAYMENT",
						amount: cleanPaid.toFixed(2),
						balanceAfter: postBal.toFixed(2),
						paymentMode: payment?.paymentMode ?? "Cash",
						referenceNumber: `PAY-${invoiceNumber}`,
						proofAttachmentUrl: null,
						description: `Payment against Bill #${invoiceNumber} [by ${authCheck.user.email}]`,
						transactionDate: effectiveDate,
					});
				}
			}

			if (existing.vendorId !== vendorId) {
				await rebuildVendorLedgerBalances(tx, existing.vendorId);
			}
			await rebuildVendorLedgerBalances(tx, vendorId);

			// 4. Update purchase & replace items
			await tx
				.update(purchases)
				.set({
					invoiceNumber,
					vendorId,
					vendorName: vendorRecord.name,
					branchId,
					subtotalAmount: subtotal.toFixed(2),
					discountMode,
					discountAmount: computedDiscount.toFixed(2),
					totalAmount: netTotal.toFixed(2),
					paidAmount: cleanPaid.toFixed(2),
					balanceDue: balanceDue.toFixed(2),
					paymentStatus,
					remarks: remarks?.trim() || null,
					purchaseDate: effectiveDate,
				})
				.where(eq(purchases.id, existing.id));

			await tx.delete(purchaseItems).where(eq(purchaseItems.purchaseId, existing.id));
			await tx.insert(purchaseItems).values(
				newItemRows.map((row) => ({
					...row,
					purchaseId: existing.id,
				}))
			);

			await tx.insert(notifications).values({
				id: `NOTIF-${crypto.randomUUID().slice(0, 12)}`,
				title: `Purchase Bill #${invoiceNumber} Updated`,
				description: `Updated purchase (${vendorRecord.name}, Rs. ${netTotal.toLocaleString()}) [by ${authCheck.user.email}]`,
				notificationType: "orders",
				branchId,
				isRead: false,
				isUrgent: false,
				actionUrl: "/dashboard/purchases",
				actionLabel: "View Purchases",
				createdAt: new Date(),
			});

			return {
				id: existing.id,
				invoiceNumber,
				vendorName: vendorRecord.name,
				totalAmount: netTotal,
				paidAmount: cleanPaid,
				balanceDue,
			};
		});

		if (!updated) {
			return NextResponse.json({ success: false, error: "Purchase bill not found" }, { status: 404 });
		}

		return NextResponse.json({
			success: true,
			message: `Purchase Bill #${updated.invoiceNumber} updated successfully!`,
			purchase: updated,
		});
	} catch (error: unknown) {
	  if (error instanceof ClosedDay) return error.response();
		if (error instanceof PurchaseConflict) return NextResponse.json({ success: false, error: error.message }, { status: 409 });
		console.error("Error updating purchase bill:", error);
		return NextResponse.json(
			{ success: false, error: "Failed to update purchase bill" },
			{ status: 500 }
		);
	}
}
