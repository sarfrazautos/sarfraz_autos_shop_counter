import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import {
  stockTransfers,
  stockTransferItems,
  productBranchStock,
  products,
  branches,
} from '@/schema';
import { and, desc, eq } from 'drizzle-orm';

export async function GET(req: NextRequest) {
  try {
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
        productId: String(it.productId || ''),
        productName: String(it.productName || 'Spare Part'),
        sku: String(it.sku || 'SKU'),
        bikeModel: String(it.bikeModel || 'Universal'),
        quantity: Math.max(1, parseInt(String(it.quantity || 1), 10) || 1),
      }))
      .filter((it) => it.productId);

    if (validItems.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Valid product items are required' },
        { status: 400 }
      );
    }

    const transferId = `TRF-${Date.now()}`;
    const transferNumber = `TRF-${Math.floor(10000 + Math.random() * 90000)}`;
    const totalQuantity = validItems.reduce((sum, it) => sum + it.quantity, 0);

    await db.insert(stockTransfers).values({
      id: transferId,
      transferNumber,
      fromBranchId,
      toBranchId,
      totalItems: validItems.length,
      totalQuantity,
      remarks: remarks?.trim() || null,
      transferredBy: transferredBy?.trim() || 'Admin',
      transferDate: new Date(),
      createdAt: new Date(),
    });

    for (let idx = 0; idx < validItems.length; idx++) {
      const it = validItems[idx];

      await db.insert(stockTransferItems).values({
        id: `TRFI-${transferId}-${idx + 1}`,
        transferId,
        productId: it.productId,
        productName: it.productName,
        sku: it.sku,
        bikeModel: it.bikeModel,
        quantity: it.quantity,
      });

      // 1. Deduct from source branch
      const fromStock = await db.query.productBranchStock.findFirst({
        where: and(
          eq(productBranchStock.productId, it.productId),
          eq(productBranchStock.branchId, fromBranchId)
        ),
      });

      if (fromStock) {
        await db
          .update(productBranchStock)
          .set({
            stockQuantity: fromStock.stockQuantity - it.quantity,
            updatedAt: new Date(),
          })
          .where(eq(productBranchStock.id, fromStock.id));
      } else {
        await db.insert(productBranchStock).values({
          id: `PBS-${it.productId}-${fromBranchId}`,
          productId: it.productId,
          branchId: fromBranchId,
          stockQuantity: -it.quantity,
          updatedAt: new Date(),
        });
      }

      // 2. Add to destination branch
      const toStock = await db.query.productBranchStock.findFirst({
        where: and(
          eq(productBranchStock.productId, it.productId),
          eq(productBranchStock.branchId, toBranchId)
        ),
      });

      if (toStock) {
        await db
          .update(productBranchStock)
          .set({
            stockQuantity: toStock.stockQuantity + it.quantity,
            updatedAt: new Date(),
          })
          .where(eq(productBranchStock.id, toStock.id));
      } else {
        await db.insert(productBranchStock).values({
          id: `PBS-${it.productId}-${toBranchId}`,
          productId: it.productId,
          branchId: toBranchId,
          stockQuantity: it.quantity,
          updatedAt: new Date(),
        });
      }

      // 3. Recalculate total stock cleanly
      const allBranchStocks = await db.query.productBranchStock.findMany({
        where: eq(productBranchStock.productId, it.productId),
      });
      const newTotal = allBranchStocks.reduce((s, r) => s + r.stockQuantity, 0);

      await db
        .update(products)
        .set({ totalStock: newTotal, updatedAt: new Date() })
        .where(eq(products.id, it.productId));
    }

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
      { success: false, error: error.message || 'Failed to complete stock transfer' },
      { status: 500 }
    );
  }
}
