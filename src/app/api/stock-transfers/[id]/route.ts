import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { db, getTxDb } from '@/db';
import {
  stockTransfers,
  stockTransferItems,
  productBranchStock,
  products,
  branchSettlementTransactions,
} from '@/schema';
import { requireAdmin } from '@/lib/session';
import { parseBackDateInput } from '@/lib/date-utils';

const patchTransferSchema = z.object({
  transferDate: z.string().trim().max(30).nullable().optional(),
  remarks: z.string().trim().max(500).nullable().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().trim().min(1).max(50),
        quantity: z.coerce.number().int().min(1).max(100_000),
        freeQuantity: z.coerce.number().int().min(0).max(100_000).default(0),
        unitCost: z.coerce.number().finite().min(0).max(10_000_000).optional(),
        discountPercent: z.coerce.number().finite().min(0).max(100).default(0),
      })
    )
    .min(1)
    .max(200),
});

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { id } = await params;
    const body = await req.json();
    const parsed = patchTransferSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid transfer update payload' },
        { status: 400 }
      );
    }

    const existing = await db.query.stockTransfers.findFirst({
      where: eq(stockTransfers.id, id),
      with: { items: true },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Stock transfer not found' }, { status: 404 });
    }

    const { items, remarks, transferDate } = parsed.data;
    const effectiveTransferDate = transferDate
      ? parseBackDateInput(transferDate)
      : existing.transferDate;

    const prodIds = Array.from(new Set(items.map((it) => it.productId)));
    const catalogProducts = await db.select().from(products).where(inArray(products.id, prodIds));
    const prodMap = new Map(catalogProducts.map((p) => [p.id, p]));

    for (const pid of prodIds) {
      if (!prodMap.has(pid)) {
        return NextResponse.json({ success: false, error: `Unknown product ID: ${pid}` }, { status: 400 });
      }
    }

    const oldQtyByProd = new Map<string, number>();
    for (const oldItem of existing.items) {
      oldQtyByProd.set(oldItem.productId, (oldQtyByProd.get(oldItem.productId) || 0) + oldItem.quantity);
    }

    const newQtyByProd = new Map<string, number>();
    let totalQuantity = 0;
    let totalValue = 0;

    const newItemRows = items.map((it, idx) => {
      const prod = prodMap.get(it.productId)!;
      const baseCost = it.unitCost !== undefined ? it.unitCost : Number(prod.costPrice || 0);
      const effectiveCost =
        it.discountPercent > 0
          ? Number((baseCost * (1 - it.discountPercent / 100)).toFixed(2))
          : Number(baseCost.toFixed(2));
      const lineTotal = Number((effectiveCost * it.quantity).toFixed(2));
      const movedUnits = it.quantity + it.freeQuantity;

      totalQuantity += movedUnits;
      totalValue = Number((totalValue + lineTotal).toFixed(2));
      newQtyByProd.set(prod.id, (newQtyByProd.get(prod.id) || 0) + movedUnits);

      return {
        id: `TRFI-${existing.id}-${crypto.randomUUID().slice(0, 6)}-${idx + 1}`,
        transferId: existing.id,
        productId: prod.id,
        productName: prod.name,
        sku: prod.sku,
        bikeModel: prod.bikeModel,
        quantity: movedUnits,
        unitCost: effectiveCost.toFixed(2),
        lineTotal: lineTotal.toFixed(2),
      };
    });

    await getTxDb().transaction(async (tx) => {
      const allProds = new Set([...oldQtyByProd.keys(), ...newQtyByProd.keys()]);
      for (const prodId of allProds) {
        const delta = (newQtyByProd.get(prodId) || 0) - (oldQtyByProd.get(prodId) || 0);
        if (delta === 0) continue;

        // Reconcile source branch (-delta)
        const fromRow = await tx.query.productBranchStock.findFirst({
          where: and(
            eq(productBranchStock.productId, prodId),
            eq(productBranchStock.branchId, existing.fromBranchId)
          ),
        });
        if (fromRow) {
          await tx
            .update(productBranchStock)
            .set({ stockQuantity: sql`${productBranchStock.stockQuantity} - ${delta}`, updatedAt: new Date() })
            .where(eq(productBranchStock.id, fromRow.id));
        } else {
          await tx.insert(productBranchStock).values({
            id: `PBS-${crypto.randomUUID().slice(0, 12)}`,
            productId: prodId,
            branchId: existing.fromBranchId,
            stockQuantity: -delta,
            updatedAt: new Date(),
          });
        }

        // Reconcile destination branch (+delta)
        const toRow = await tx.query.productBranchStock.findFirst({
          where: and(
            eq(productBranchStock.productId, prodId),
            eq(productBranchStock.branchId, existing.toBranchId)
          ),
        });
        if (toRow) {
          await tx
            .update(productBranchStock)
            .set({ stockQuantity: sql`${productBranchStock.stockQuantity} + ${delta}`, updatedAt: new Date() })
            .where(eq(productBranchStock.id, toRow.id));
        } else {
          await tx.insert(productBranchStock).values({
            id: `PBS-${crypto.randomUUID().slice(0, 12)}`,
            productId: prodId,
            branchId: existing.toBranchId,
            stockQuantity: delta,
            updatedAt: new Date(),
          });
        }
      }

      await tx.delete(stockTransferItems).where(eq(stockTransferItems.transferId, existing.id));
      await tx.insert(stockTransferItems).values(newItemRows);

      await tx
        .update(stockTransfers)
        .set({
          totalItems: newItemRows.length,
          totalQuantity,
          totalValue: totalValue.toFixed(2),
          remarks: remarks !== undefined ? remarks?.trim() || null : existing.remarks,
          transferDate: effectiveTransferDate,
        })
        .where(eq(stockTransfers.id, existing.id));

      await tx
        .update(branchSettlementTransactions)
        .set({
          amount: totalValue.toFixed(2),
          transactionDate: effectiveTransferDate,
          notes:
            remarks !== undefined
              ? remarks?.trim() || `Stock transfer #${existing.transferNumber} (edited)`
              : undefined,
        })
        .where(eq(branchSettlementTransactions.transferId, existing.id));
    });

    return NextResponse.json({
      success: true,
      message: `Transfer #${existing.transferNumber} updated (Rs. ${totalValue.toLocaleString()}).`,
    });
  } catch (error) {
    console.error('PATCH /api/stock-transfers/[id] error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to update stock transfer' },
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

    const existing = await db.query.stockTransfers.findFirst({
      where: eq(stockTransfers.id, id),
      with: { items: true },
    });

    if (!existing) {
      return NextResponse.json({ success: false, error: 'Stock transfer not found' }, { status: 404 });
    }

    const qtyByProd = new Map<string, number>();
    for (const item of existing.items) {
      qtyByProd.set(item.productId, (qtyByProd.get(item.productId) || 0) + (Number(item.quantity) || 0));
    }

    let alreadyDeleted = false;
    await getTxDb().transaction(async (tx) => {
      const lockRes = await tx.execute(sql`SELECT id FROM stock_transfers WHERE id = ${existing.id} FOR UPDATE`);
      if (!lockRes.rows || lockRes.rows.length === 0) {
        alreadyDeleted = true;
        return;
      }
      for (const [prodId, qty] of qtyByProd.entries()) {
        if (qty <= 0) continue;

        // Restore source branch (+qty)
        const fromRow = await tx.query.productBranchStock.findFirst({
          where: and(
            eq(productBranchStock.productId, prodId),
            eq(productBranchStock.branchId, existing.fromBranchId)
          ),
        });
        if (fromRow) {
          await tx
            .update(productBranchStock)
            .set({ stockQuantity: sql`${productBranchStock.stockQuantity} + ${qty}`, updatedAt: new Date() })
            .where(eq(productBranchStock.id, fromRow.id));
        } else {
          await tx.insert(productBranchStock).values({
            id: `PBS-${crypto.randomUUID().slice(0, 12)}`,
            productId: prodId,
            branchId: existing.fromBranchId,
            stockQuantity: qty,
            updatedAt: new Date(),
          });
        }

        // Deduct destination branch (-qty)
        const toRow = await tx.query.productBranchStock.findFirst({
          where: and(
            eq(productBranchStock.productId, prodId),
            eq(productBranchStock.branchId, existing.toBranchId)
          ),
        });
        if (toRow) {
          await tx
            .update(productBranchStock)
            .set({ stockQuantity: sql`${productBranchStock.stockQuantity} - ${qty}`, updatedAt: new Date() })
            .where(eq(productBranchStock.id, toRow.id));
        } else {
          await tx.insert(productBranchStock).values({
            id: `PBS-${crypto.randomUUID().slice(0, 12)}`,
            productId: prodId,
            branchId: existing.toBranchId,
            stockQuantity: -qty,
            updatedAt: new Date(),
          });
        }
      }

      await tx
        .delete(branchSettlementTransactions)
        .where(eq(branchSettlementTransactions.transferId, existing.id));

      await tx.delete(stockTransfers).where(eq(stockTransfers.id, existing.id));
    });

    if (alreadyDeleted) {
      return NextResponse.json({ success: false, error: 'Stock transfer already deleted' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      message: `Transfer #${existing.transferNumber} deleted and branch stock restored.`,
    });
  } catch (error) {
    console.error('DELETE /api/stock-transfers/[id] error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to delete stock transfer' },
      { status: 500 }
    );
  }
}
