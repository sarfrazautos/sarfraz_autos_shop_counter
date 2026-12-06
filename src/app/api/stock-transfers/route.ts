import crypto from 'node:crypto';
import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import {
  stockTransfers,
  stockTransferItems,
  productBranchStock,
  products,
  branches,
} from '@/schema';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';

export async function GET(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { searchParams } = new URL(req.url);
    const branchId = searchParams.get('branchId');

    const rows = await db.query.stockTransfers.findMany({
      orderBy: [desc(stockTransfers.transferDate)],
      limit: 100,
      with: {
        fromBranch: true,
        toBranch: true,
        items: true,
      },
    });

    const filtered =
      branchId && branchId !== 'all'
        ? rows.filter((r) => r.fromBranchId === branchId || r.toBranchId === branchId)
        : rows;

    const formatted = filtered.map((r) => ({
      id: r.id,
      transferNumber: r.transferNumber,
      fromBranchId: r.fromBranchId,
      fromBranchName: r.fromBranch?.shortName || r.fromBranch?.name || r.fromBranchId,
      toBranchId: r.toBranchId,
      toBranchName: r.toBranch?.shortName || r.toBranch?.name || r.toBranchId,
      totalItems: r.totalItems,
      totalQuantity: r.totalQuantity,
      remarks: r.remarks || '',
      transferredBy: r.transferredBy,
      transferDate: r.transferDate.toISOString(),
      items: r.items.map((it) => ({
        id: it.id,
        productId: it.productId,
        productName: it.productName,
        sku: it.sku,
        bikeModel: it.bikeModel,
        quantity: it.quantity,
      })),
    }));

    return NextResponse.json({ success: true, data: formatted });
  } catch (error: any) {
    console.error('GET /api/stock-transfers error:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to fetch stock transfers' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const body = await req.json();
    const {
      fromBranchId,
      toBranchId,
      items = [],
      remarks = '',
      transferredBy = 'Admin',
    } = body;

    if (!fromBranchId || !toBranchId) {
      return NextResponse.json(
        { success: false, error: 'Source and Destination branches are required' },
        { status: 400 }
      );
    }

    if (fromBranchId === toBranchId) {
      return NextResponse.json(
        { success: false, error: 'Source and Destination branches must be different' },
        { status: 400 }
      );
    }

    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Please add at least one product to transfer' },
        { status: 400 }
      );
    }

    const [fromBranch, toBranch] = await Promise.all([
      db.query.branches.findFirst({ where: eq(branches.id, fromBranchId) }),
      db.query.branches.findFirst({ where: eq(branches.id, toBranchId) }),
    ]);

    if (!fromBranch || !toBranch) {
      return NextResponse.json(
        { success: false, error: 'Selected branch not found' },
        { status: 404 }
      );
    }

    const validItems = items
      .map((it: any) => ({
        productId: String(it.productId || '').trim(),
        quantity: Number(it.quantity),
      }))
      .filter((it) => it.productId && Number.isInteger(it.quantity) && it.quantity >= 1 && it.quantity <= 100_000);

    if (validItems.length === 0 || validItems.length !== items.length) {
      return NextResponse.json(
        { success: false, error: 'All transfer items must have a valid productId and positive whole-number quantity' },
        { status: 400 }
      );
    }

    const prodIds = Array.from(new Set(validItems.map((it) => it.productId)));
    const [catalogProducts, fromStocks, toStocks] = await Promise.all([
      db.select().from(products).where(inArray(products.id, prodIds)),
      db.select().from(productBranchStock).where(and(inArray(productBranchStock.productId, prodIds), eq(productBranchStock.branchId, fromBranchId))),
      db.select().from(productBranchStock).where(and(inArray(productBranchStock.productId, prodIds), eq(productBranchStock.branchId, toBranchId))),
    ]);

    const prodMap = new Map(catalogProducts.map((p) => [p.id, p]));
    const fromStockMap = new Map(fromStocks.map((s) => [s.productId, s]));
    const toStockMap = new Map(toStocks.map((s) => [s.productId, s]));

    const qtyByProd = new Map<string, number>();
    for (const it of validItems) {
      if (!prodMap.has(it.productId)) {
        return NextResponse.json({ success: false, error: `Unknown product ID: ${it.productId}` }, { status: 400 });
      }
      qtyByProd.set(it.productId, (qtyByProd.get(it.productId) || 0) + it.quantity);
    }

    for (const [prodId, needed] of qtyByProd.entries()) {
      const fromStock = fromStockMap.get(prodId);
      const prod = prodMap.get(prodId)!;
      if (!fromStock || fromStock.stockQuantity < needed) {
        return NextResponse.json(
          {
            success: false,
            error: `Insufficient stock for "${prod.name}" in "${fromBranch.name}". Available: ${fromStock?.stockQuantity ?? 0}, Requested: ${needed}.`,
          },
          { status: 409 }
        );
      }
    }

    const transferId = `TRF-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const transferNumber = `TRF-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const totalQuantity = validItems.reduce((sum, it) => sum + it.quantity, 0);

    const transferItemRows = validItems.map((it, idx) => {
      const prod = prodMap.get(it.productId)!;
      return {
        id: `TRFI-${transferId}-${idx + 1}`,
        transferId,
        productId: prod.id,
        productName: prod.name,
        sku: prod.sku,
        bikeModel: prod.bikeModel,
        quantity: it.quantity,
      };
    });

    const batchStatements: any[] = [
      db.insert(stockTransfers).values({
        id: transferId,
        transferNumber,
        fromBranchId,
        toBranchId,
        totalItems: validItems.length,
        totalQuantity,
        remarks: remarks?.trim() || null,
        transferredBy: authCheck.user.email,
        transferDate: new Date(),
        createdAt: new Date(),
      }),
      db.insert(stockTransferItems).values(transferItemRows),
    ];

    for (const [prodId, qty] of qtyByProd.entries()) {
      batchStatements.push(
        db
          .update(productBranchStock)
          .set({
            stockQuantity: sql`${productBranchStock.stockQuantity} - ${qty}`,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(productBranchStock.productId, prodId),
              eq(productBranchStock.branchId, fromBranchId),
              sql`${productBranchStock.stockQuantity} >= ${qty}`
            )
          )
      );

      if (toStockMap.has(prodId)) {
        batchStatements.push(
          db
            .update(productBranchStock)
            .set({
              stockQuantity: sql`${productBranchStock.stockQuantity} + ${qty}`,
              updatedAt: new Date(),
            })
            .where(and(eq(productBranchStock.productId, prodId), eq(productBranchStock.branchId, toBranchId)))
        );
      } else {
        batchStatements.push(
          db.insert(productBranchStock).values({
            id: `PBS-${crypto.randomUUID().slice(0, 12)}`,
            productId: prodId,
            branchId: toBranchId,
            stockQuantity: qty,
            updatedAt: new Date(),
          })
        );
      }
    }

    await db.batch(batchStatements as [any, ...any[]]);

    return NextResponse.json({
      success: true,
      data: {
        id: transferId,
        transferNumber,
        fromBranchName: fromBranch.shortName || fromBranch.name,
        toBranchName: toBranch.shortName || toBranch.name,
        totalItems: validItems.length,
        totalQuantity,
      },
      message: `Transferred ${totalQuantity} units from ${fromBranch.shortName} to ${toBranch.shortName}`,
    });
  } catch (error: any) {
    console.error('POST /api/stock-transfers error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to complete stock transfer' },
      { status: 500 }
    );
  }
}
