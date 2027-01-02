import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import {
  products,
  orders,
  orderItems,
  purchases,
  purchaseItems,
} from '@/schema';
import { pageNumber, pagination } from "@/lib/report-page"
import { and, eq, lt, ne, sql, inArray } from 'drizzle-orm';

export async function GET(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const branchId = 'main';
    const where = lt(products.totalStock,0)
    const [count] = await db.select({n:sql`count(*)`}).from(products).where(where)
    const info = pagination(pageNumber(new URL(req.url).searchParams.get("page")), Number(count.n))
    const pageProducts = await db.select().from(products).where(where).orderBy(products.name,products.id).limit(25).offset((info.page-1)*25)
    const ids = pageProducts.map(p=>p.id)

    // 2. Aggregate total sold quantities per product in this branch (non-cancelled orders, including free bonus qty)
    const soldRows = await db
      .select({
        productId: orderItems.productId,
        totalSold: sql<number>`COALESCE(SUM(${orderItems.quantity} + ${orderItems.freeQuantity}), 0)`,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(and(ne(orders.orderStatus, 'Cancelled'),inArray(orderItems.productId,ids)))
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
      .where(inArray(purchaseItems.productId,ids)).groupBy(purchaseItems.productId);

    const purchasedMap = new Map<string, number>();
    for (const r of purchasedRows) {
      purchasedMap.set(r.productId, Number(r.totalPurchased || 0));
    }

    const deficitItems = pageProducts.map(prod => {
      const currentBranchStock = prod.totalStock;
      const totalSold = soldMap.get(prod.id) || 0;
      const totalPurchased = purchasedMap.get(prod.id) || 0;
      const deficitQty = Math.abs(currentBranchStock);
              const cost =
          Number(prod.costPrice || 0) > 0
            ? Number(prod.costPrice)
            : Number((Number(prod.wholesalePrice || 0) * 0.85).toFixed(2));
        return {
          productId: prod.id,
          isFixedRate: prod.isFixedRate,
          productName: prod.name,
          sku: prod.sku,
          bikeModel: prod.bikeModel,
          purchaseRate: cost,
          quantity: deficitQty,
          freeQuantity: 0,
          isNetScheme: false,
          schemeNote: `Minus Stock (${currentBranchStock})`,
          lineTotal: cost * deficitQty,
          currentBranchStock,
          totalSold,
          totalPurchased,
        };
    });

    return NextResponse.json({
      success: true,
      branchId,
      count: info.totalCount, pagination:info,
      items: deficitItems,
    });
  } catch (error: any) {
    console.error('Error loading deficit stock items:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load sold/minus stock items' },
      { status: 500 }
    );
  }
}
