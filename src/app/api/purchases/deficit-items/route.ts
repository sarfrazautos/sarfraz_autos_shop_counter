import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import {
  products,
  productBranchStock,
  orders,
  orderItems,
  purchases,
  purchaseItems,
} from '@/schema';
import { eq, and, ne, sql } from 'drizzle-orm';

export async function GET(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { searchParams } = new URL(req.url);
    const branchId = searchParams.get('branchId') || 'main';

    // 1. Fetch all products with their branch stock for the target branch
    const allProducts = await db.query.products.findMany({
      with: {
        branchStock: {
          where: eq(productBranchStock.branchId, branchId),
        },
      },
    });

    // 2. Aggregate total sold quantities per product in this branch (non-cancelled orders)
    const soldRows = await db
      .select({
        productId: orderItems.productId,
        totalSold: sql<number>`COALESCE(SUM(${orderItems.quantity}), 0)`,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(and(eq(orders.branchId, branchId), ne(orders.orderStatus, 'Cancelled')))
      .groupBy(orderItems.productId);

    const soldMap = new Map<string, number>();
    for (const r of soldRows) {
      soldMap.set(r.productId, Number(r.totalSold || 0));
    }

    // 3. Aggregate total purchased quantities per product in this branch
    const purchasedRows = await db
      .select({
        productId: purchaseItems.productId,
        totalPurchased: sql<number>`COALESCE(SUM(${purchaseItems.quantity} + ${purchaseItems.freeQuantity}), 0)`,
      })
      .from(purchaseItems)
      .innerJoin(purchases, eq(purchaseItems.purchaseId, purchases.id))
      .where(eq(purchases.branchId, branchId))
      .groupBy(purchaseItems.productId);

    const purchasedMap = new Map<string, number>();
    for (const r of purchasedRows) {
      purchasedMap.set(r.productId, Number(r.totalPurchased || 0));
    }

    // 4. Identify products with negative stock OR unpurchased sales deficit at 0 stock
    const deficitItems = [];

    for (const prod of allProducts) {
      const currentBranchStock = prod.branchStock?.[0]?.stockQuantity ?? 0;
      const totalSold = soldMap.get(prod.id) || 0;
      const totalPurchased = purchasedMap.get(prod.id) || 0;

      let deficitQty = 0;
      let reason: 'negative_stock' | 'unpurchased_sales' = 'negative_stock';

      if (currentBranchStock < 0) {
        deficitQty = Math.abs(currentBranchStock);
        reason = 'negative_stock';
      } else if (currentBranchStock === 0 && totalSold > totalPurchased) {
        deficitQty = totalSold - totalPurchased;
        reason = 'unpurchased_sales';
      }

      if (deficitQty > 0) {
        const cost = prod.costPrice ? Number(prod.costPrice) : Number((Number(prod.wholesalePrice || 0) * 0.85).toFixed(2));
        deficitItems.push({
          productId: prod.id,
          productName: prod.name,
          sku: prod.sku,
          bikeModel: prod.bikeModel,
          purchaseRate: cost,
          quantity: deficitQty,
          freeQuantity: 0,
          isNetScheme: false,
          schemeNote:
            reason === 'negative_stock'
              ? `Minus Stock (${currentBranchStock})`
              : `Sold (${totalSold}) vs Purchased (${totalPurchased})`,
          lineTotal: cost * deficitQty,
          currentBranchStock,
          totalSold,
          totalPurchased,
        });
      }
    }

    return NextResponse.json({
      success: true,
      branchId,
      count: deficitItems.length,
      items: deficitItems,
    });
  } catch (error: any) {
    console.error('Error loading deficit stock items:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to load sold/minus stock items' },
      { status: 500 }
    );
  }
}
