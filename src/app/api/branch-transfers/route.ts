import crypto from 'node:crypto';
import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db, getTxDb } from '@/db';
import { products, productBranchStock, stockTransfers, stockTransferItems } from '@/schema';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { BRANCH_DISPLAY_NAME } from '@/lib/branch-config';

const transferItemSchema = z.object({
	productId: z.string().optional(),
	sku: z.string().min(1),
	quantity: z.coerce.number().int().positive(),
	unitCost: z.coerce.number().min(0).optional(),
});

const sendTransferSchema = z.object({
	mode: z.literal('send'),
	toBranch: z.string().trim().min(1, 'Destination branch is required').max(80),
	remarks: z.string().trim().max(500).optional(),
	items: z.array(transferItemSchema).min(1, 'Add at least one product to transfer'),
});

const receiveTransferSchema = z.object({
	mode: z.literal('receive'),
	transferNumber: z.string().trim().min(1, 'Transfer number is required').max(50),
	fromBranch: z.string().trim().min(1, 'Sender branch is required').max(80),
	remarks: z.string().trim().max(500).optional(),
	items: z.array(transferItemSchema).min(1, 'No items found in transfer file'),
});

const payloadSchema = z.discriminatedUnion('mode', [sendTransferSchema, receiveTransferSchema]);

function encodeRemarks(direction: 'OUT' | 'IN', otherBranch: string, note?: string): string {
	const safeBranch = otherBranch.replace(/[|\]]/g, '').trim();
	const prefix =
		direction === 'OUT'
			? `[BT:OUT|TO=${safeBranch}]`
			: `[BT:IN|FROM=${safeBranch}]`;
	const cleanNote = (note || '').trim();
	return cleanNote ? `${prefix} ${cleanNote}` : prefix;
}

function parseRemarks(raw?: string | null): {
	direction: 'OUT' | 'IN';
	counterpartyBranch: string;
	note: string;
} {
	const text = (raw || '').trim();
	const outMatch = text.match(/^\[BT:OUT\|TO=([^\]]+)\]\s*(.*)$/);
	if (outMatch) {
		return {
			direction: 'OUT',
			counterpartyBranch: outMatch[1].trim(),
			note: outMatch[2].trim(),
		};
	}
	const inMatch = text.match(/^\[BT:IN\|FROM=([^\]]+)\]\s*(.*)$/);
	if (inMatch) {
		return {
			direction: 'IN',
			counterpartyBranch: inMatch[1].trim(),
			note: inMatch[2].trim(),
		};
	}
	return {
		direction: 'OUT',
		counterpartyBranch: 'Other Branch',
		note: text,
	};
}

export async function GET(req: NextRequest) {
	try {
		const authCheck = await requireAdmin(req);
		if (authCheck.errorResponse) return authCheck.errorResponse;

		const { searchParams } = new URL(req.url);
		const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
		const pageSize = 12;

		const countRows = await db
			.select({ count: sql<number>`count(*)` })
			.from(stockTransfers);
		const totalCount = Number(countRows[0]?.count || 0);
		const totalPages = Math.ceil(totalCount / pageSize);
		const safePage = totalPages > 0 ? Math.min(page, totalPages) : 1;
		const offset = (safePage - 1) * pageSize;

		const rows = await db.query.stockTransfers.findMany({
			orderBy: [desc(stockTransfers.transferDate), desc(stockTransfers.createdAt)],
			limit: pageSize,
			offset,
			with: {
				items: true,
			},
		});

		const data = rows.map((r) => {
			const meta = parseRemarks(r.remarks);
			const fromBranch =
				meta.direction === 'OUT' ? BRANCH_DISPLAY_NAME : meta.counterpartyBranch;
			const toBranch =
				meta.direction === 'OUT' ? meta.counterpartyBranch : BRANCH_DISPLAY_NAME;
			return {
				id: r.id,
				transferNumber: r.transferNumber,
				direction: meta.direction,
				fromBranch,
				toBranch,
				totalItems: r.totalItems,
				totalQuantity: r.totalQuantity,
				totalValue: Number(r.totalValue || 0),
				remarks: meta.note,
				transferredBy: r.transferredBy,
				transferDate: r.transferDate.toISOString(),
				items: (r.items || []).map((it) => ({
					id: it.id,
					productId: it.productId,
					productName: it.productName,
					sku: it.sku,
					bikeModel: it.bikeModel,
					quantity: it.quantity,
					unitCost: Number(it.unitCost || 0),
					lineTotal: Number(it.lineTotal || 0),
				})),
			};
		});

		return NextResponse.json({
			success: true,
			data,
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
		console.error('GET /api/branch-transfers error:', error);
		return NextResponse.json(
			{ success: false, error: 'Failed to load branch transfers' },
			{ status: 500 }
		);
	}
}

export async function POST(req: NextRequest) {
	try {
		const authCheck = await requireAdmin(req);
		if (authCheck.errorResponse) return authCheck.errorResponse;

		const body = await req.json();
		const parsed = payloadSchema.safeParse(body);
		if (!parsed.success) {
			return NextResponse.json(
				{
					success: false,
					error: parsed.error.issues[0]?.message || 'Invalid transfer payload',
				},
				{ status: 400 }
			);
		}

		const data = parsed.data;
		const isSend = data.mode === 'send';
		const transferId = `BT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
		const transferNumber = isSend
			? `TRF-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${crypto
					.randomBytes(2)
					.toString('hex')
					.toUpperCase()}`
			: data.transferNumber.trim();

		// Duplicate guard for incoming Excel imports
		if (!isSend) {
			const existing = await db.query.stockTransfers.findFirst({
				where: eq(stockTransfers.transferNumber, transferNumber),
				columns: { id: true },
			});
			if (existing) {
				return NextResponse.json(
					{
						success: false,
						error: `Transfer #${transferNumber} has already been imported on this branch.`,
					},
					{ status: 409 }
				);
			}
		}

		// Load all catalog products by id or SKU for accurate matching
		const allProducts = await db
			.select({
				id: products.id,
				sku: products.sku,
				name: products.name,
				bikeModel: products.bikeModel,
				costPrice: products.costPrice,
				wholesalePrice: products.wholesalePrice,
			})
			.from(products);

		const byId = new Map(allProducts.map((p) => [p.id, p]));
		const bySku = new Map(allProducts.map((p) => [p.sku.trim().toLowerCase(), p]));

		const resolvedAgg = new Map<
			string,
			{
				product: (typeof allProducts)[number];
				quantity: number;
				unitCost: number;
			}
		>();
		const missingSkus: string[] = [];

		for (const rawItem of data.items) {
			const matched =
				(rawItem.productId ? byId.get(rawItem.productId) : undefined) ||
				bySku.get(rawItem.sku.trim().toLowerCase());
			if (!matched) {
				missingSkus.push(rawItem.sku);
				continue;
			}
			const fallbackCost = Number(matched.costPrice || matched.wholesalePrice || 0);
			const unitCost =
				rawItem.unitCost !== undefined && Number.isFinite(rawItem.unitCost) && rawItem.unitCost > 0
					? rawItem.unitCost
					: fallbackCost;
			const prev = resolvedAgg.get(matched.id);
			if (prev) {
				prev.quantity += rawItem.quantity;
			} else {
				resolvedAgg.set(matched.id, {
					product: matched,
					quantity: rawItem.quantity,
					unitCost: Number(unitCost.toFixed(2)),
				});
			}
		}

		if (missingSkus.length > 0) {
			return NextResponse.json(
				{
					success: false,
					error: `These SKU(s) were not found in this branch's catalog: ${missingSkus.slice(0, 5).join(', ')}`,
				},
				{ status: 400 }
			);
		}

		if (resolvedAgg.size === 0) {
			return NextResponse.json(
				{ success: false, error: 'No valid products found to transfer.' },
				{ status: 400 }
			);
		}

		const itemRows = Array.from(resolvedAgg.values()).map((entry, idx) => {
			const lineTotal = Number((entry.quantity * entry.unitCost).toFixed(2));
			return {
				id: `${transferId}-ITM-${idx + 1}`,
				transferId,
				productId: entry.product.id,
				productName: entry.product.name,
				sku: entry.product.sku,
				bikeModel: entry.product.bikeModel,
				quantity: entry.quantity,
				freeQuantity: 0,
				unitCost: entry.unitCost.toFixed(2),
				lineTotal: lineTotal.toFixed(2),
			};
		});

		const totalItems = itemRows.length;
		const totalQuantity = itemRows.reduce((s, it) => s + it.quantity, 0);
		const totalValue = Number(
			itemRows.reduce((s, it) => s + Number(it.lineTotal), 0).toFixed(2)
		);
		const remarks = isSend
			? encodeRemarks('OUT', data.toBranch, data.remarks)
			: encodeRemarks('IN', data.fromBranch, data.remarks);
		const targetBranchId = 'main';
		const productIds = Array.from(resolvedAgg.keys());
		const txDb = getTxDb();

		await txDb.transaction(async (tx) => {
			const existingStocks = await tx
				.select({ productId: productBranchStock.productId })
				.from(productBranchStock)
				.where(
					and(
						inArray(productBranchStock.productId, productIds),
						eq(productBranchStock.branchId, targetBranchId)
					)
				);
			const existingStockSet = new Set(existingStocks.map((s) => s.productId));

			await tx.insert(stockTransfers).values({
				id: transferId,
				transferNumber,
				fromBranchId: targetBranchId,
				toBranchId: targetBranchId,
				totalItems,
				totalQuantity,
				totalValue: totalValue.toFixed(2),
				remarks,
				transferredBy: authCheck.user.name || authCheck.user.email || 'Admin',
				transferDate: new Date(),
			});

			await tx.insert(stockTransferItems).values(itemRows);

			for (const entry of resolvedAgg.values()) {
				const delta = isSend ? -entry.quantity : entry.quantity;
				if (existingStockSet.has(entry.product.id)) {
					await tx
						.update(productBranchStock)
						.set({
							stockQuantity: sql`${productBranchStock.stockQuantity} + ${delta}`,
							updatedAt: new Date(),
						})
						.where(
							and(
								eq(productBranchStock.productId, entry.product.id),
								eq(productBranchStock.branchId, targetBranchId)
							)
						);
				} else {
					await tx.insert(productBranchStock).values({
						id: `pbs_${entry.product.id}_${targetBranchId}`,
						productId: entry.product.id,
						branchId: targetBranchId,
						stockQuantity: delta,
						updatedAt: new Date(),
					});
				}

				await tx
					.update(products)
					.set({
						totalStock: sql`${products.totalStock} + ${delta}`,
						status: sql`CASE WHEN ${products.totalStock} + ${delta} <= 0 THEN 'Out of Stock' WHEN ${products.totalStock} + ${delta} <= ${products.lowStockThreshold} THEN 'Low Stock' ELSE 'In Stock' END`,
						updatedAt: new Date(),
					})
					.where(eq(products.id, entry.product.id));
			}
		});

		return NextResponse.json({
			success: true,
			data: {
				id: transferId,
				transferNumber,
				direction: isSend ? 'OUT' : 'IN',
				totalItems,
				totalQuantity,
				totalValue,
			},
			message: isSend
				? `Sent ${totalQuantity} pcs (${totalItems} items) to ${data.toBranch} — stock deducted! Transfer #${transferNumber}`
				: `Received ${totalQuantity} pcs (${totalItems} items) from ${data.fromBranch} — stock added! Transfer #${transferNumber}`,
		});
	} catch (error) {
		console.error('POST /api/branch-transfers error:', error);
		return NextResponse.json(
			{ success: false, error: 'Failed to save branch transfer' },
			{ status: 500 }
		);
	}
}
