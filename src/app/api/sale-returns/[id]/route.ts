import { financialChange } from '@/lib/financial-history';
import { checkOpenDays, ClosedDay } from '@/lib/security/idempotency';
import { recordSnapshot } from '@/lib/orders/refund';
import { checkReturn, ConfirmRefund } from '@/lib/orders/check-return';
import { ReturnError } from '@/lib/orders/refund';
import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { db, getTxDb } from '@/db';
import {
	saleReturns,
	saleReturnItems,
	claimItems,
	products,
	branches,
	customers,
	customerLedgerTransactions,
} from '@/schema';
import { requireMasterAdmin } from '@/lib/session';
import { parseBackDateInput } from '@/lib/date-utils';
import { rebuildCustomerLedgerBalances } from '@/lib/customers/recalculate-customer-ledger';
import { recordBankTransaction, reverseBankTransactionsByReference } from '@/lib/bank-ledger';

const REPLACEMENT_MARKER = '[Replacement from Stock]';

function isReplacementClaimRecord(
	returnType?: string | null,
	refundMode?: string | null,
	reason?: string | null
): boolean {
	return (
		returnType === 'Claim' &&
		(refundMode === 'Stock Replacement' || /\[Replacement from Stock\]/i.test(reason || ''))
	);
}

const patchSaleReturnSchema = z.object({
	customerId: z.string().trim().min(1).max(50).optional(),
	branchId: z.string().trim().min(1).max(50).optional(),
	returnType: z.enum(['Normal Return', 'Claim']).optional(),
	deductReplacementStock: z.boolean().optional(),
	refundMode: z.enum(['Ledger Credit', 'Cash Refund', 'Bank Refund', 'Stock Replacement']).optional(),
	bankAccountId: z.string().trim().max(50).nullable().optional(),
	returnDate: z.string().trim().max(30).nullable().optional(),
	reason: z.string().trim().max(500).nullable().optional(),
	confirmedAmount: z.number().finite().nonnegative().optional(),
	discountAmount: z.coerce.number().finite().min(0).max(10_000_000).optional(),
	items: z
		.array(
			z.object({
				productId: z.string().trim().min(1).max(50),
				quantity: z.coerce.number().int().min(1).max(100_000),
				unitRate: z.coerce.number().finite().min(0).max(10_000_000),
			})
		)
		.min(1, 'At least 1 returned item is required')
		.max(200),
});

export async function PATCH(
	req: NextRequest,
	{ params }: { params: Promise<{ id: string }> }
) {
	try {
		const authCheck = await requireMasterAdmin(req);
		if (authCheck.errorResponse) return authCheck.errorResponse;

		const { id } = await params;
		const cleanId = decodeURIComponent(id).trim();
		const body = await req.json();
		const parsed = patchSaleReturnSchema.safeParse(body);
		if (!parsed.success) {
			return NextResponse.json(
				{ success: false, error: parsed.error.issues[0]?.message || 'Invalid update payload' },
				{ status: 400 }
			);
		}

		const existing = await db.query.saleReturns.findFirst({
			where: eq(saleReturns.id, cleanId),
			with: { items: true },
		});

		if (!existing) {
			return NextResponse.json({ success: false, error: 'Sale return not found' }, { status: 404 });
		}

		const data = parsed.data;
		const nextCustomerId = data.customerId ?? existing.customerId;
		const nextBranchId = 'main';
		const nextReturnType = (data.returnType ?? existing.returnType ?? 'Normal Return') as 'Normal Return' | 'Claim';
		const nextRefundMode = (data.refundMode ?? existing.refundMode) as
			| 'Ledger Credit'
			| 'Cash Refund'
			| 'Bank Refund'
			| 'Stock Replacement';
		const prevWasReplacement = isReplacementClaimRecord(existing.returnType, existing.refundMode, existing.reason);
		const nextIsReplacement = nextRefundMode === 'Stock Replacement';
		if (data.deductReplacementStock && !nextIsReplacement) throw new ReturnError('Choose a replacement or a refund.');
		const nextBankAccountId = nextRefundMode === 'Bank Refund' ? data.bankAccountId : null;
		if (nextRefundMode === 'Bank Refund' && !nextBankAccountId) throw new ReturnError('Select a bank for this refund.');
		if (!existing.orderId && existing.invoiceNumber) throw new ReturnError('Check the missing original invoice before editing.');
		const effectiveReturnDate = data.returnDate ? parseBackDateInput(data.returnDate) : existing.returnDate;

		if (nextRefundMode === 'Stock Replacement' && nextReturnType !== 'Claim') {
			return NextResponse.json(
				{ success: false, error: 'Stock Replacement mode is only valid for Claim returns.' },
				{ status: 400 }
			);
		}
		if (nextRefundMode === 'Ledger Credit' && nextCustomerId === 'walkin') {
			return NextResponse.json(
				{ success: false, error: 'Walk-in returns must use Cash Refund, Bank Refund, or Stock Replacement.' },
				{ status: 400 }
			);
		}

		const [branchRecord, customerRecord] = await Promise.all([
			db.query.branches.findFirst({ where: eq(branches.id, nextBranchId) }),
			nextCustomerId !== 'walkin'
				? db.query.customers.findFirst({ where: eq(customers.id, nextCustomerId) })
				: Promise.resolve(null),
		]);

		if (!branchRecord) {
			return NextResponse.json({ success: false, error: 'Selected branch not found' }, { status: 404 });
		}
		if (nextCustomerId !== 'walkin' && !customerRecord) {
			return NextResponse.json({ success: false, error: 'Selected customer not found' }, { status: 404 });
		}

		const prodIds = Array.from(new Set(data.items.map((it) => it.productId)));
		const catalogProducts = await db.select().from(products).where(inArray(products.id, prodIds));
		const prodMap = new Map(catalogProducts.map((p) => [p.id, p]));
		for (const pid of prodIds) {
			if (!prodMap.has(pid)) {
				return NextResponse.json({ success: false, error: `Unknown product ID: ${pid}` }, { status: 400 });
			}
		}

		let totalQuantity = 0;
		let grossTotal = 0;
		const newStockAddByProd = new Map<string, number>();

		const newItemRows = data.items.map((it, idx) => {
			const prod = prodMap.get(it.productId)!;
			const unitRate = Number(it.unitRate.toFixed(2));
			const lineTotal = Number((unitRate * it.quantity).toFixed(2));
			totalQuantity += it.quantity;
			grossTotal = Number((grossTotal + lineTotal).toFixed(2));
			newStockAddByProd.set(prod.id, (newStockAddByProd.get(prod.id) || 0) + it.quantity);

			return {
				id: `SRI-${existing.id}-${crypto.randomUUID().slice(0, 6)}-${idx + 1}`,
				returnId: existing.id,
				productId: prod.id,
				replacementUnitCost: nextIsReplacement
					? (prevWasReplacement ? existing.items.find(i => i.productId === prod.id)?.replacementUnitCost : prod.costPrice)
					: null,
				productName: prod.name,
				sku: prod.sku,
				bikeModel: prod.bikeModel,
				unitRate: unitRate.toFixed(2),
				quantity: it.quantity,
				lineTotal: lineTotal.toFixed(2),
			};
		});

		const cleanDiscount = Math.min(grossTotal, Math.max(0, Number((data.discountAmount ?? 0).toFixed(2))));
		let netReturnAmount = Math.max(0, Number((grossTotal - cleanDiscount).toFixed(2)));
		const nextCustomerName = customerRecord ? customerRecord.name : 'Walk-in Retail Rider';
		const rawReason = (
			data.reason !== undefined
				? data.reason?.trim() || ''
				: existing.reason || ''
		)
			.replace(/\s*\[Disc:\s*-Rs\.[^\]]+\]/gi, '')
			.replace(/\s*\[Replacement from Stock\]/gi, '')
			.trim();
		const reasonTags: string[] = [];
		if (nextIsReplacement) reasonTags.push(REPLACEMENT_MARKER);
		if (!existing.orderId && cleanDiscount > 0) reasonTags.push(`[Disc: -Rs. ${cleanDiscount.toLocaleString()}]`);
		const finalReason = [rawReason, ...reasonTags].filter(Boolean).join(' ') || null;

		await financialChange('Return', existing.id, authCheck.user.email, async (tx) => {
			if (existing.courierCollectionStatus) throw new ReturnError('Posted courier returns are locked to preserve payment history.');
			await checkOpenDays(tx, existing.returnDate, effectiveReturnDate);
			await tx.select({ id: saleReturns.id }).from(saleReturns).where(eq(saleReturns.id, existing.id)).for('update');
			const latest = await tx.query.saleReturns.findFirst({ where: eq(saleReturns.id, existing.id), with: { items: true } });
			if (!latest || recordSnapshot(latest) !== recordSnapshot(existing))
				throw new ReturnError('Return changed. Refresh before trying again.');
			if (existing.orderId) {
				netReturnAmount = await checkReturn(tx, existing.orderId, nextCustomerId, null,
					newItemRows, data.confirmedAmount ?? netReturnAmount, nextRefundMode, existing.id);
			}
			// Preserve existing claim dispatch metadata when editing a Claim return
			const existingClaimsByProd = new Map<
				string,
				{ status: string; sentAt: Date | null; companyNote: string | null }
			>();
			if (existing.returnType === 'Claim') {
				const prevClaims = await tx
					.select({
						productId: claimItems.productId,
						status: claimItems.status,
						sentAt: claimItems.sentAt,
						companyNote: claimItems.companyNote,
					})
					.from(claimItems)
					.where(eq(claimItems.returnId, existing.id));
				for (const pc of prevClaims) {
					if (pc.productId && !existingClaimsByProd.has(pc.productId)) {
						existingClaimsByProd.set(pc.productId, {
							status: pc.status,
							sentAt: pc.sentAt,
							companyNote: pc.companyNote,
						});
					}
				}
				await tx.delete(claimItems).where(eq(claimItems.returnId, existing.id));
				if (prevWasReplacement) {
					const oldQtyByProd = new Map<string, number>();
					for (const oldIt of existing.items) {
						if (oldIt.productId) {
							oldQtyByProd.set(oldIt.productId, (oldQtyByProd.get(oldIt.productId) || 0) + Number(oldIt.quantity || 0));
						}
					}
					for (const [prodId, qty] of oldQtyByProd.entries()) {
						if (qty <= 0) continue;
						const updatedProd = await tx
							.update(products)
							.set({
								totalStock: sql`${products.totalStock} + ${qty}`,
								updatedAt: new Date(),
							})
							.where(eq(products.id, prodId))
							.returning({ totalStock: products.totalStock, lowStockThreshold: products.lowStockThreshold });

						if (updatedProd[0]) {
							const nt = updatedProd[0].totalStock;
							await tx
								.update(products)
								.set({ status: nt <= 0 ? 'Out of Stock' : nt <= updatedProd[0].lowStockThreshold ? 'Low Stock' : 'In Stock' })
								.where(eq(products.id, prodId));
						}
					}
				}
			} else {
				const oldQtyByProd = new Map<string, number>();
				for (const oldIt of existing.items) {
					if (oldIt.productId) {
						oldQtyByProd.set(oldIt.productId, (oldQtyByProd.get(oldIt.productId) || 0) + Number(oldIt.quantity || 0));
					}
				}
				for (const [prodId, qty] of oldQtyByProd.entries()) {
					if (qty <= 0) continue;
					const updatedProd = await tx
						.update(products)
						.set({
							totalStock: sql`${products.totalStock} - ${qty}`,
							updatedAt: new Date(),
						})
						.where(eq(products.id, prodId))
						.returning({ totalStock: products.totalStock, lowStockThreshold: products.lowStockThreshold });

					if (updatedProd[0]) {
						const nt = updatedProd[0].totalStock;
						await tx
							.update(products)
							.set({ status: nt <= 0 ? 'Out of Stock' : nt <= updatedProd[0].lowStockThreshold ? 'Low Stock' : 'In Stock' })
							.where(eq(products.id, prodId));
					}
				}
			}

			// 2. Apply new claimItems or Normal Return stock
			if (nextReturnType === 'Claim') {
				const discountScale = grossTotal > 0 ? netReturnAmount / grossTotal : 1;
				await tx.insert(claimItems).values(
					newItemRows.map((row, idx) => ({
						id: `CLM-${existing.id}-${crypto.randomUUID().slice(0, 6)}-${idx + 1}`,
						returnId: existing.id,
						returnNumber: existing.returnNumber,
						productId: row.productId,
						productName: row.productName,
						sku: row.sku,
						bikeModel: row.bikeModel,
						customerId: customerRecord ? customerRecord.id : 'walkin',
						customerName: nextCustomerName,
						branchId: nextBranchId,
						quantity: row.quantity,
						unitRate: row.unitRate,
						lineTotal: existing.orderId ? row.lineTotal : (Number(row.lineTotal) * discountScale).toFixed(2),
						reason: [rawReason, nextIsReplacement ? REPLACEMENT_MARKER : ''].filter(Boolean).join(' ') || null,
						status: existingClaimsByProd.get(row.productId)?.status || 'Pending',
						sentAt: existingClaimsByProd.get(row.productId)?.sentAt ?? null,
						companyNote: existingClaimsByProd.get(row.productId)?.companyNote ?? null,
						claimDate: effectiveReturnDate,
						createdAt: new Date(),
					}))
				);
				if (nextIsReplacement) {
					for (const [prodId, qty] of newStockAddByProd.entries()) {
						const updatedProd = await tx
							.update(products)
							.set({
								totalStock: sql`${products.totalStock} - ${qty}`,
								updatedAt: new Date(),
							})
							.where(eq(products.id, prodId))
							.returning({ totalStock: products.totalStock, lowStockThreshold: products.lowStockThreshold });

						if (updatedProd[0]) {
							const nt = updatedProd[0].totalStock;
							await tx
								.update(products)
								.set({ status: nt <= 0 ? 'Out of Stock' : nt <= updatedProd[0].lowStockThreshold ? 'Low Stock' : 'In Stock' })
								.where(eq(products.id, prodId));
						}
					}
				}
			} else {
				for (const [prodId, qty] of newStockAddByProd.entries()) {
					const updatedProd = await tx
						.update(products)
						.set({
							totalStock: sql`${products.totalStock} + ${qty}`,
							updatedAt: new Date(),
						})
						.where(eq(products.id, prodId))
						.returning({ totalStock: products.totalStock, lowStockThreshold: products.lowStockThreshold });

					if (updatedProd[0]) {
						const nt = updatedProd[0].totalStock;
						await tx
							.update(products)
							.set({ status: nt <= 0 ? 'Out of Stock' : nt <= updatedProd[0].lowStockThreshold ? 'Low Stock' : 'In Stock' })
							.where(eq(products.id, prodId));
					}
				}
			}

			// 3. Replace saleReturnItems & update saleReturns header
			await tx.execute(sql`select fifo_undo_return(${existing.id})`);
			await tx.delete(saleReturnItems).where(eq(saleReturnItems.returnId, existing.id));
			await tx.insert(saleReturnItems).values(newItemRows);

			await tx
				.update(saleReturns)
				.set({
					customerId: customerRecord ? customerRecord.id : 'walkin',
					customerName: nextCustomerName,
					branchId: nextBranchId,
					returnType: nextReturnType,
					refundMode: nextRefundMode,
					bankAccountId: nextBankAccountId,
					totalItems: newItemRows.length,
					totalQuantity,
					totalAmount: netReturnAmount.toFixed(2),
					reason: finalReason,
					returnDate: effectiveReturnDate,
				})
				.where(eq(saleReturns.id, existing.id));

			await tx.execute(sql`select fifo_return(${existing.id})`);
			// 4. Sync Customer Ledger ('Return Adjustment')
			await tx
				.delete(customerLedgerTransactions)
				.where(
					and(
						eq(customerLedgerTransactions.voucherNumber, existing.returnNumber),
						eq(customerLedgerTransactions.transactionType, 'Return Adjustment')
					)
				);

			if (existing.customerId && existing.customerId !== 'walkin' && existing.customerId !== nextCustomerId) {
				await rebuildCustomerLedgerBalances(tx, existing.customerId);
			}

			if (nextRefundMode === 'Ledger Credit' && customerRecord && netReturnAmount > 0) {
				await tx.insert(customerLedgerTransactions).values({
					id: `CLT-${crypto.randomUUID().slice(0, 12)}`,
					customerId: customerRecord.id,
					orderId: existing.orderId,
					voucherNumber: existing.returnNumber,
					transactionType: 'Return Adjustment',
					description: `Sale Return #${existing.returnNumber}${
						existing.invoiceNumber ? ` (Inv #${existing.invoiceNumber})` : ''
					} — ${totalQuantity} pcs returned${
						!existing.orderId && cleanDiscount > 0 ? ` (Disc -Rs. ${cleanDiscount.toLocaleString()})` : ''
					} [edited by ${authCheck.user.email}]`,
					debitAmount: '0.00',
					creditAmount: netReturnAmount.toFixed(2),
					runningBalance: '0.00',
					collectorName: authCheck.user.name || 'Counter Cashier',
					proofUrl: null,
					transactionDate: effectiveReturnDate,
				});
			}

			if (customerRecord) {
				await rebuildCustomerLedgerBalances(tx, customerRecord.id);
			}

			// 5. Sync Bank Ledger
			await reverseBankTransactionsByReference(tx, existing.id);
			if (nextRefundMode === 'Bank Refund' && nextBankAccountId && netReturnAmount > 0) {
				await recordBankTransaction(tx, {
					bankAccountId: nextBankAccountId,
					sourceType: 'Customer Refund',
					referenceId: existing.id,
					voucherNumber: existing.returnNumber,
					partyName: nextCustomerName,
					description: `Sale Return Bank Refund #${existing.returnNumber} [edited by ${authCheck.user.email}]`,
					inflowAmount: 0,
					outflowAmount: netReturnAmount,
					createdByUserId: authCheck.user.email,
					transactionDate: effectiveReturnDate,
				});
			}
		});

		return NextResponse.json({
			success: true,
			message: `Sale Return #${existing.returnNumber} updated successfully!`,
		});
	} catch (error) {
	  if (error instanceof ClosedDay) return error.response();
		if (error instanceof ReturnError) {
			return NextResponse.json({ success: false, error: error.message, confirmedAmount: error instanceof ConfirmRefund ? error.amount : undefined }, { status: 400 });
		}
		console.error('PATCH /api/sale-returns/[id] error:', error);
		return NextResponse.json(
			{ success: false, error: 'Failed to update sale return' },
			{ status: 500 }
		);
	}
}

export async function DELETE(
	req: NextRequest,
	{ params }: { params: Promise<{ id: string }> }
) {
	try {
		const authCheck = await requireMasterAdmin(req);
		if (authCheck.errorResponse) return authCheck.errorResponse;

		const { id } = await params;
		const cleanId = decodeURIComponent(id).trim();

		const existing = await db.query.saleReturns.findFirst({
			where: eq(saleReturns.id, cleanId),
			with: { items: true },
		});

		if (!existing) {
			return NextResponse.json({ success: false, error: 'Sale return not found' }, { status: 404 });
		}

		let alreadyDeleted = false;
		await financialChange('Return', existing.id, authCheck.user.email, async (tx) => {
			if (existing.courierCollectionStatus) throw new ReturnError('Posted courier returns are locked to preserve payment history.');
			await checkOpenDays(tx, existing.returnDate);
			await tx.select({ id: saleReturns.id }).from(saleReturns).where(eq(saleReturns.id, existing.id)).for('update');
			const latest = await tx.query.saleReturns.findFirst({ where: eq(saleReturns.id, existing.id), with: { items: true } });
			if (!latest || recordSnapshot(latest) !== recordSnapshot(existing))
				throw new ReturnError('Return changed. Refresh before trying again.');

			// 1. Reverse claimItems or Normal Return stock
			if (existing.returnType === 'Claim') {
				await tx.delete(claimItems).where(eq(claimItems.returnId, existing.id));
				if (isReplacementClaimRecord(existing.returnType, existing.refundMode, existing.reason)) {
					const qtyByProd = new Map<string, number>();
					for (const item of existing.items) {
						if (item.productId) {
							qtyByProd.set(item.productId, (qtyByProd.get(item.productId) || 0) + Number(item.quantity || 0));
						}
					}
					for (const [prodId, qty] of qtyByProd.entries()) {
						if (qty <= 0) continue;
						const updatedProd = await tx
							.update(products)
							.set({
								totalStock: sql`${products.totalStock} + ${qty}`,
								updatedAt: new Date(),
							})
							.where(eq(products.id, prodId))
							.returning({ totalStock: products.totalStock, lowStockThreshold: products.lowStockThreshold });

						if (updatedProd[0]) {
							const nt = updatedProd[0].totalStock;
							await tx
								.update(products)
								.set({ status: nt <= 0 ? 'Out of Stock' : nt <= updatedProd[0].lowStockThreshold ? 'Low Stock' : 'In Stock' })
								.where(eq(products.id, prodId));
						}
					}
				}
			} else {
				const qtyByProd = new Map<string, number>();
				for (const item of existing.items) {
					if (item.productId) {
						qtyByProd.set(item.productId, (qtyByProd.get(item.productId) || 0) + Number(item.quantity || 0));
					}
				}
				for (const [prodId, qty] of qtyByProd.entries()) {
					if (qty <= 0) continue;
					const updatedProd = await tx
						.update(products)
						.set({
							totalStock: sql`${products.totalStock} - ${qty}`,
							updatedAt: new Date(),
						})
						.where(eq(products.id, prodId))
						.returning({ totalStock: products.totalStock, lowStockThreshold: products.lowStockThreshold });

					if (updatedProd[0]) {
						const nt = updatedProd[0].totalStock;
						await tx
							.update(products)
							.set({ status: nt <= 0 ? 'Out of Stock' : nt <= updatedProd[0].lowStockThreshold ? 'Low Stock' : 'In Stock' })
							.where(eq(products.id, prodId));
					}
				}
			}

			// 2. Remove linked Return Adjustment from customer ledger & rebuild balance
			await tx
				.delete(customerLedgerTransactions)
				.where(
					and(
						eq(customerLedgerTransactions.voucherNumber, existing.returnNumber),
						eq(customerLedgerTransactions.transactionType, 'Return Adjustment')
					)
				);

			if (existing.customerId && existing.customerId !== 'walkin') {
				await rebuildCustomerLedgerBalances(tx, existing.customerId);
			}

			// 3. Reverse any Bank Refund transaction
			await reverseBankTransactionsByReference(tx, existing.id);

			// 4. Delete saleReturn (cascade deletes saleReturnItems)
			await tx.execute(sql`select fifo_undo_return(${existing.id})`);
			await tx.delete(saleReturns).where(eq(saleReturns.id, existing.id));
		});

		if (alreadyDeleted) {
			return NextResponse.json({ success: false, error: 'Sale return already deleted' }, { status: 404 });
		}

		return NextResponse.json({
			success: true,
			message: `Sale Return #${existing.returnNumber} deleted and stock/ledger reversed.`,
		});
	} catch (error) {
	  if (error instanceof ClosedDay) return error.response();
		if (error instanceof ReturnError) return NextResponse.json({ success: false, error: error.message }, { status: 409 });
		console.error('DELETE /api/sale-returns/[id] error:', error);
		return NextResponse.json(
			{ success: false, error: 'Failed to delete sale return' },
			{ status: 500 }
		);
	}
}
