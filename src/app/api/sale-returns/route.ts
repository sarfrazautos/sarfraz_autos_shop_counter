import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { db, getTxDb } from '@/db';
import {
	saleReturns,
	saleReturnItems,
	claimItems,
	orders,
	products,
	productBranchStock,
	branches,
	customers,
	customerLedgerTransactions,
	notifications,
} from '@/schema';
import { requirePermission } from '@/lib/session';
import { parseBackDateInput } from '@/lib/date-utils';
import { rebuildCustomerLedgerBalances } from '@/lib/customers/recalculate-customer-ledger';
import { recordBankTransaction } from '@/lib/bank-ledger';

const createSaleReturnSchema = z.object({
	orderId: z.string().trim().max(50).nullable().optional(),
	invoiceNumber: z.string().trim().max(50).nullable().optional(),
	customerId: z.string().trim().min(1).max(50).default('walkin'),
	branchId: z.string().trim().min(1).max(50).default('main'),
	returnType: z.enum(['Normal Return', 'Claim']).default('Normal Return'),
	deductReplacementStock: z.boolean().optional().default(false),
	refundMode: z.enum(['Ledger Credit', 'Cash Refund', 'Bank Refund', 'Stock Replacement']).default('Ledger Credit'),
	bankAccountId: z.string().trim().max(50).nullable().optional(),
	returnDate: z.string().trim().max(30).nullable().optional(),
	reason: z.string().trim().max(500).nullable().optional(),
	discountAmount: z.coerce.number().finite().min(0).max(10_000_000).optional(),
	items: z
		.array(
			z.object({
				productId: z.string().trim().min(1).max(50),
				quantity: z.coerce.number().int().min(1).max(100_000),
				unitRate: z.coerce.number().finite().min(0).max(10_000_000).optional(),
			})
		)
		.min(1, 'At least 1 returned item is required')
		.max(200),
});

export async function GET(req: NextRequest) {
	try {
		const authCheck = await requirePermission(req, 'sale-returns');
		if (authCheck.errorResponse) return authCheck.errorResponse;

		const { searchParams } = new URL(req.url);
		const search = searchParams.get('search')?.trim();
		const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
		const pageSize = 12;
		const requestedBranchId = searchParams.get('branchId');
		const branchId =
			authCheck.user.userType === 'staff' ? authCheck.user.branchId : requestedBranchId;
		const customerId = searchParams.get('customerId');

		const conditions = [];
		if (branchId && branchId !== 'all') conditions.push(eq(saleReturns.branchId, branchId));
		if (customerId && customerId !== 'all') conditions.push(eq(saleReturns.customerId, customerId));
		if (search) {
			conditions.push(
				sql`(${saleReturns.returnNumber} ILIKE ${`%${search}%`} OR ${saleReturns.customerName} ILIKE ${`%${search}%`} OR COALESCE(${saleReturns.invoiceNumber}, '') ILIKE ${`%${search}%`})`
			);
		}

		const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

		const countRows = await db
			.select({ count: sql<number>`count(*)` })
			.from(saleReturns)
			.where(whereClause);
		const totalCount = Number(countRows[0]?.count || 0);
		const totalPages = Math.ceil(totalCount / pageSize);
		const safePage = totalPages > 0 ? Math.min(page, totalPages) : 1;
		const offset = (safePage - 1) * pageSize;

		const rows = await db.query.saleReturns.findMany({
			where: whereClause,
			orderBy: [desc(saleReturns.returnDate)],
			limit: pageSize,
			offset,
			with: {
				items: true,
				branch: true,
			},
		});

		const formatted = rows.map((r) => ({
			id: r.id,
			returnNumber: r.returnNumber,
			orderId: r.orderId,
			invoiceNumber: r.invoiceNumber,
			customerId: r.customerId,
			customerName: r.customerName,
			branchId: r.branchId,
			branchName: r.branch?.shortName || r.branch?.name || r.branchId,
			returnType: r.returnType || 'Normal Return',
			refundMode: r.refundMode,
			totalItems: r.totalItems,
			totalQuantity: r.totalQuantity,
			totalAmount: Number(r.totalAmount || 0),
			reason: r.reason || '',
			createdByUserId: r.createdByUserId,
			returnDate: r.returnDate.toISOString(),
			items: r.items.map((it) => ({
				id: it.id,
				productId: it.productId,
				productName: it.productName,
				sku: it.sku,
				bikeModel: it.bikeModel,
				unitRate: Number(it.unitRate || 0),
				quantity: it.quantity,
				lineTotal: Number(it.lineTotal || 0),
			})),
		}));

		return NextResponse.json({
			success: true,
			data: formatted,
			pagination: {
				page: safePage,
				pageSize,
				totalCount,
				totalPages,
				hasNextPage: safePage < totalPages,
				hasPrevPage: safePage > 1,
			},
		});
	} catch (error) {
		console.error('GET /api/sale-returns error:', error);
		return NextResponse.json(
			{ success: false, error: 'Failed to load sale returns' },
			{ status: 500 }
		);
	}
}

export async function POST(req: NextRequest) {
	try {
		const authCheck = await requirePermission(req, 'sale-returns');
		if (authCheck.errorResponse) return authCheck.errorResponse;

		const body = await req.json();
		const parsed = createSaleReturnSchema.safeParse(body);
		if (!parsed.success) {
			return NextResponse.json(
				{ success: false, error: parsed.error.issues[0]?.message || 'Invalid sale return payload' },
				{ status: 400 }
			);
		}

		const {
			orderId,
			invoiceNumber,
			customerId,
			branchId: requestedBranchId,
			returnType,
			deductReplacementStock,
			refundMode,
			bankAccountId,
			returnDate,
			reason,
			discountAmount,
			items,
		} = parsed.data;

		const branchId =
			authCheck.user.userType === 'staff' ? authCheck.user.branchId : requestedBranchId;

		const isReplacementClaim =
			returnType === 'Claim' && (deductReplacementStock || refundMode === 'Stock Replacement');

		if (refundMode === 'Stock Replacement' && returnType !== 'Claim') {
			return NextResponse.json(
				{ success: false, error: 'Stock Replacement mode is only valid for Claim returns.' },
				{ status: 400 }
			);
		}
		if (refundMode === 'Ledger Credit' && customerId === 'walkin') {
			return NextResponse.json(
				{ success: false, error: 'Walk-in returns must use Cash Refund, Bank Refund, or Stock Replacement.' },
				{ status: 400 }
			);
		}

		const cleanOrderKey = orderId ? orderId.trim().replace(/^#/, '') : null;
		const cleanInvKey = invoiceNumber ? invoiceNumber.trim().replace(/^#/, '') : null;
		const orderLookupKey = cleanOrderKey || cleanInvKey;

		const [branchRecord, customerRecord, linkedOrder] = await Promise.all([
			db.query.branches.findFirst({ where: eq(branches.id, branchId) }),
			customerId !== 'walkin'
				? db.query.customers.findFirst({ where: eq(customers.id, customerId) })
				: Promise.resolve(null),
			orderLookupKey
				? db.query.orders.findFirst({
						where: or(eq(orders.id, orderLookupKey), eq(orders.invoiceNumber, orderLookupKey)),
						with: { items: true },
					})
				: Promise.resolve(null),
		]);

		if (!branchRecord) {
			return NextResponse.json({ success: false, error: 'Selected branch not found' }, { status: 404 });
		}
		if (customerId !== 'walkin' && !customerRecord) {
			return NextResponse.json({ success: false, error: 'Selected customer not found' }, { status: 404 });
		}

		const prodIds = Array.from(new Set(items.map((it) => it.productId)));
		const catalogProducts = await db.select().from(products).where(inArray(products.id, prodIds));
		const prodMap = new Map(catalogProducts.map((p) => [p.id, p]));

		for (const pid of prodIds) {
			if (!prodMap.has(pid)) {
				return NextResponse.json({ success: false, error: `Unknown product ID: ${pid}` }, { status: 400 });
			}
		}

		const orderItemRateMap = new Map<string, number>();
		const orderItemQtyMap = new Map<string, number>();
		if (linkedOrder) {
			if (authCheck.user.userType === 'staff' && linkedOrder.branchId !== branchId) {
				return NextResponse.json(
					{ success: false, error: 'Forbidden: Cannot create a return for an order from another branch.' },
					{ status: 403 }
				);
			}
			if (linkedOrder.customerId && linkedOrder.customerId !== customerId) {
				return NextResponse.json(
					{ success: false, error: 'Return customer does not match the linked invoice customer.' },
					{ status: 400 }
				);
			}
			if (linkedOrder.items) {
				for (const oi of linkedOrder.items) {
					if (oi.productId) {
						orderItemRateMap.set(oi.productId, Number(oi.unitRate || 0));
						orderItemQtyMap.set(oi.productId, (orderItemQtyMap.get(oi.productId) || 0) + Number(oi.quantity || 0));
					}
				}
			}
			const existingReturns = await db
				.select({
					productId: saleReturnItems.productId,
					qty: saleReturnItems.quantity,
				})
				.from(saleReturnItems)
				.innerJoin(saleReturns, eq(saleReturnItems.returnId, saleReturns.id))
				.where(eq(saleReturns.orderId, linkedOrder.id));

			const alreadyReturnedMap = new Map<string, number>();
			for (const er of existingReturns) {
				alreadyReturnedMap.set(er.productId, (alreadyReturnedMap.get(er.productId) || 0) + Number(er.qty || 0));
			}

			const requestedQtyByProd = new Map<string, number>();
			for (const it of items) {
				requestedQtyByProd.set(it.productId, (requestedQtyByProd.get(it.productId) || 0) + it.quantity);
			}
			for (const [pid, reqQty] of requestedQtyByProd.entries()) {
				const soldQty = orderItemQtyMap.get(pid) || 0;
				const prevRet = alreadyReturnedMap.get(pid) || 0;
				const remaining = Math.max(0, soldQty - prevRet);
				if (soldQty === 0 || reqQty > remaining) {
					const pname = prodMap.get(pid)?.name || pid;
					return NextResponse.json(
						{
							success: false,
							error: `Cannot return ${reqQty} of "${pname}". Remaining returnable qty on invoice: ${remaining}.`,
						},
						{ status: 400 }
					);
				}
			}
		}

		const effectiveReturnDate = parseBackDateInput(returnDate);
		const returnId = `SR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
		const returnNumber = `SRN-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
		const customerName = customerRecord ? customerRecord.name : 'Walk-in Retail Rider';

		let totalQuantity = 0;
		let totalAmount = 0;
		const stockAddByProd = new Map<string, number>();
		const isStaffUser = authCheck.user.userType === 'staff';

		const returnItemRows = items.map((it, idx) => {
			const prod = prodMap.get(it.productId)!;
			const orderRate = orderItemRateMap.get(prod.id);
			const defaultRate =
				orderRate ?? Number(prod.wholesalePrice || prod.retailPrice || 0);
			let unitRate = it.unitRate !== undefined ? Number(it.unitRate.toFixed(2)) : defaultRate;
			if (isStaffUser && unitRate > defaultRate + 0.01) {
				unitRate = defaultRate;
			}
			const lineTotal = Number((unitRate * it.quantity).toFixed(2));

			totalQuantity += it.quantity;
			totalAmount = Number((totalAmount + lineTotal).toFixed(2));
			stockAddByProd.set(prod.id, (stockAddByProd.get(prod.id) || 0) + it.quantity);

			return {
				id: `SRI-${returnId}-${idx + 1}`,
				returnId,
				productId: prod.id,
				productName: prod.name,
				sku: prod.sku,
				bikeModel: prod.bikeModel,
				unitRate: unitRate.toFixed(2),
				quantity: it.quantity,
				lineTotal: lineTotal.toFixed(2),
			};
		});

		const cleanDiscount = Math.min(totalAmount, Math.max(0, Number((discountAmount || 0).toFixed(2))));
		const netReturnAmount = Math.max(0, Number((totalAmount - cleanDiscount).toFixed(2)));
		const baseReason = (reason?.trim() || '')
			.replace(/\s*\[Replacement from Stock\]/gi, '')
			.trim();
		const reasonTags: string[] = [];
		if (isReplacementClaim) reasonTags.push('[Replacement from Stock]');
		if (cleanDiscount > 0) reasonTags.push(`[Disc: -Rs. ${cleanDiscount.toLocaleString()}]`);
		const finalReason = [baseReason, ...reasonTags].filter(Boolean).join(' ') || null;

		await getTxDb().transaction(async (tx) => {
			await tx.insert(saleReturns).values({
				id: returnId,
				returnNumber,
				orderId: linkedOrder ? linkedOrder.id : null,
				invoiceNumber: linkedOrder ? linkedOrder.invoiceNumber : invoiceNumber || null,
				customerId: customerRecord ? customerRecord.id : 'walkin',
				customerName,
				branchId,
				returnType,
				refundMode,
				totalItems: returnItemRows.length,
				totalQuantity,
				totalAmount: netReturnAmount.toFixed(2),
				reason: finalReason,
				createdByUserId: authCheck.user.email,
				returnDate: effectiveReturnDate,
				createdAt: new Date(),
			});

			await tx.insert(saleReturnItems).values(returnItemRows);

			if (returnType === 'Claim') {
				const discountScale = totalAmount > 0 ? netReturnAmount / totalAmount : 1;
				await tx.insert(claimItems).values(
					returnItemRows.map((row, idx) => ({
						id: `CLM-${returnId}-${idx + 1}`,
						returnId,
						returnNumber,
						productId: row.productId,
						productName: row.productName,
						sku: row.sku,
						bikeModel: row.bikeModel,
						customerId: customerRecord ? customerRecord.id : 'walkin',
						customerName,
						branchId,
						quantity: row.quantity,
						unitRate: row.unitRate,
						lineTotal: (Number(row.lineTotal) * discountScale).toFixed(2),
						reason: [baseReason, isReplacementClaim ? '[Replacement from Stock]' : ''].filter(Boolean).join(' ') || null,
						status: 'Pending',
						sentAt: null,
						companyNote: null,
						claimDate: effectiveReturnDate,
						createdAt: new Date(),
					}))
				);

				if (isReplacementClaim) {
					// Deduct replacement piece(s) handed over from sellable branch stock
					for (const [prodId, qty] of stockAddByProd.entries()) {
						const existingBs = await tx.query.productBranchStock.findFirst({
							where: and(
								eq(productBranchStock.productId, prodId),
								eq(productBranchStock.branchId, branchId)
							),
						});
						if (existingBs) {
							await tx
								.update(productBranchStock)
								.set({
									stockQuantity: sql`${productBranchStock.stockQuantity} - ${qty}`,
									updatedAt: new Date(),
								})
								.where(eq(productBranchStock.id, existingBs.id));
						} else {
							await tx.insert(productBranchStock).values({
								id: `PBS-${crypto.randomUUID().slice(0, 12)}`,
								productId: prodId,
								branchId,
								stockQuantity: -qty,
								updatedAt: new Date(),
							});
						}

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
				}
			} else {
				// Add returned goods back to branch stock & totalStock
				for (const [prodId, qty] of stockAddByProd.entries()) {
					const existingBs = await tx.query.productBranchStock.findFirst({
						where: and(
							eq(productBranchStock.productId, prodId),
							eq(productBranchStock.branchId, branchId)
						),
					});
					if (existingBs) {
						await tx
							.update(productBranchStock)
							.set({
								stockQuantity: sql`${productBranchStock.stockQuantity} + ${qty}`,
								updatedAt: new Date(),
							})
							.where(eq(productBranchStock.id, existingBs.id));
					} else {
						await tx.insert(productBranchStock).values({
							id: `PBS-${crypto.randomUUID().slice(0, 12)}`,
							productId: prodId,
							branchId,
							stockQuantity: qty,
							updatedAt: new Date(),
						});
					}

					const updatedProdRows = await tx
						.update(products)
						.set({
							totalStock: sql`${products.totalStock} + ${qty}`,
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
			}

			// Record Bank Refund outflow if Bank Refund with a selected bankAccountId
			if (refundMode === 'Bank Refund' && bankAccountId && netReturnAmount > 0) {
				await recordBankTransaction(tx, {
					bankAccountId,
					sourceType: 'Customer Refund',
					referenceId: returnId,
					voucherNumber: returnNumber,
					partyName: customerName,
					description: `Sale Return Bank Refund #${returnNumber}${
						linkedOrder ? ` (Inv #${linkedOrder.invoiceNumber})` : ''
					} [by ${authCheck.user.email}]`,
					inflowAmount: 0,
					outflowAmount: netReturnAmount,
					createdByUserId: authCheck.user.email,
					transactionDate: effectiveReturnDate,
				});
			}

			// Credit Customer Khata Ledger if Ledger Credit
			if (refundMode === 'Ledger Credit' && customerRecord && netReturnAmount > 0) {
				await tx.execute(sql`SELECT id FROM customers WHERE id = ${customerRecord.id} FOR UPDATE`);

				const updatedCust = await tx
					.update(customers)
					.set({
						currentBalance: sql`${customers.currentBalance} - ${netReturnAmount.toFixed(2)}::numeric`,
					})
					.where(eq(customers.id, customerRecord.id))
					.returning({ currentBalance: customers.currentBalance });

				const postBal = Number(updatedCust[0]?.currentBalance ?? 0);

				await tx.insert(customerLedgerTransactions).values({
					id: `CLT-${crypto.randomUUID().slice(0, 12)}`,
					customerId: customerRecord.id,
					orderId: linkedOrder ? linkedOrder.id : null,
					voucherNumber: returnNumber,
					transactionType: 'Return Adjustment',
					description: `Sale Return #${returnNumber}${
						linkedOrder ? ` (Inv #${linkedOrder.invoiceNumber})` : ''
					} — ${totalQuantity} pcs returned${
						cleanDiscount > 0 ? ` (Disc -Rs. ${cleanDiscount.toLocaleString()})` : ''
					} [by ${authCheck.user.email}]`,
					debitAmount: '0.00',
					creditAmount: netReturnAmount.toFixed(2),
					runningBalance: postBal.toFixed(2),
					collectorName: authCheck.user.name || 'Counter Cashier',
					proofUrl: null,
					transactionDate: effectiveReturnDate,
				});

				if (returnDate) {
					await rebuildCustomerLedgerBalances(tx, customerRecord.id);
				}
			}

			await tx.insert(notifications).values({
				id: `NOTIF-${crypto.randomUUID().slice(0, 12)}`,
				title:
					isReplacementClaim
						? `Claim Replacement #${returnNumber}`
						: returnType === 'Claim'
						? `Claim Return #${returnNumber}`
						: `Sale Return #${returnNumber}`,
				description:
					isReplacementClaim
						? `${totalQuantity} pcs replaced from ${branchRecord.shortName} stock & logged to Claim Pool for ${customerName}`
						: returnType === 'Claim'
						? `${totalQuantity} pcs logged to Claim Pool by ${customerName} (Rs. ${netReturnAmount.toLocaleString()})`
						: `${totalQuantity} pcs returned by ${customerName} (Rs. ${netReturnAmount.toLocaleString()})`,
				notificationType: 'orders',
				branchId,
				isRead: false,
				isUrgent: false,
				actionUrl: `/dashboard/sale-returns`,
				actionLabel: 'View Returns',
				createdAt: new Date(),
			});
		});

		return NextResponse.json({
			success: true,
			data: {
				id: returnId,
				returnNumber,
				returnType,
				deductReplacementStock: isReplacementClaim,
				totalAmount: netReturnAmount,
				totalQuantity,
			},
			message:
				isReplacementClaim
					? `Claim #${returnNumber} recorded! ${totalQuantity} pcs added to Claim Pool and deducted from ${branchRecord.shortName} sellable stock.`
					: returnType === 'Claim'
					? `Claim #${returnNumber} recorded! ${totalQuantity} damaged pieces added to Claim Pool (sellable stock unchanged).`
					: `Sale Return #${returnNumber} recorded! ${totalQuantity} pieces added back to ${branchRecord.shortName} stock.`,
		});
	} catch (error) {
		console.error('POST /api/sale-returns error:', error);
		return NextResponse.json(
			{ success: false, error: 'Failed to record sale return' },
			{ status: 500 }
		);
	}
}
