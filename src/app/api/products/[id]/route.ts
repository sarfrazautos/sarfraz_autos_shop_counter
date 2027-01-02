import { financialChange } from '@/lib/financial-history';
import { assignGroup, currentGroup } from '@/lib/product-groups';
import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import {
  products,
  productPriceHistory,
  orderItems,
  orders,
  purchaseItems,
  purchases,
} from '@/schema';
import { pagination, pageNumber } from "@/lib/report-page"
import { sql, ne, and, desc, eq } from 'drizzle-orm';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authCheck = await requireAdmin();
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { id } = await params;
    const prod = await db.query.products.findFirst({
      where: eq(products.id, id),
      with: {
      },
    });

    if (!prod) {
      return NextResponse.json(
        { success: false, error: 'Product not found' },
        { status: 404 }
      );
    }


    const paramsQuery = new URL(_req.url).searchParams
    const salesFilter = and(eq(orderItems.productId,id),ne(orders.orderStatus,'Cancelled'))
    const purchaseFilter = eq(purchaseItems.productId,id)
    const [[sold],[bought]] = await Promise.all([
      db.select({n:sql`count(*)`,qty:sql`sum(${orderItems.quantity})`,free:sql`sum(${orderItems.freeQuantity})`,amount:sql`sum(${orderItems.lineTotal})`})
        .from(orderItems).innerJoin(orders,eq(orderItems.orderId,orders.id)).where(salesFilter),
      db.select({n:sql`count(*)`,qty:sql`sum(${purchaseItems.quantity})`,free:sql`sum(${purchaseItems.freeQuantity})`,amount:sql`sum(${purchaseItems.lineTotal})`,
        latest:sql`(select i.purchase_rate from purchase_items i join purchases p on p.id=i.purchase_id where i.product_id=${id} order by p.purchase_date desc,i.id desc limit 1)`})
        .from(purchaseItems).innerJoin(purchases,eq(purchaseItems.purchaseId,purchases.id)).where(purchaseFilter)
    ])
    const salesPage = pagination(pageNumber(paramsQuery.get("salesPage")),Number(sold.n))
    const purchasePage = pagination(pageNumber(paramsQuery.get("purchasePage")),Number(bought.n))
    const [activeSales,purchaseRows] = await Promise.all([
      db
        .select({
          id: orderItems.id,
          orderId: orders.id,
          invoiceNumber: orders.invoiceNumber,
          customerId: orders.customerId,
          customerName: orders.customerName,
          customerCity: orders.customerCity,
          branchId: orders.branchId,
          orderStatus: orders.orderStatus,
          quantity: orderItems.quantity,
          freeQuantity: orderItems.freeQuantity,
          unitRate: orderItems.unitRate,
          lineTotal: orderItems.lineTotal,
          date: orders.createdAt,
        })
        .from(orderItems)
        .innerJoin(orders, eq(orderItems.orderId, orders.id))
        .where(salesFilter)
        .orderBy(desc(orders.createdAt),desc(orderItems.id))
        .limit(25).offset((salesPage.page-1)*25),
      db
        .select({
          id: purchaseItems.id,
          purchaseId: purchases.id,
          invoiceNumber: purchases.invoiceNumber,
          vendorId: purchases.vendorId,
          vendorName: purchases.vendorName,
          branchId: purchases.branchId,
          quantity: purchaseItems.quantity,
          freeQuantity: purchaseItems.freeQuantity,
          purchaseRate: purchaseItems.purchaseRate,
          lineTotal: purchaseItems.lineTotal,
          date: purchases.purchaseDate,
        })
        .from(purchaseItems)
        .innerJoin(purchases, eq(purchaseItems.purchaseId, purchases.id))
        .where(purchaseFilter)
        .orderBy(desc(purchases.purchaseDate),desc(purchaseItems.id))
        .limit(25).offset((purchasePage.page-1)*25),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        id: prod.id,
        sku: prod.sku,
        name: prod.name,
        brand: prod.brand,
        category: prod.category,
        type: prod.listingType,
        bikeModel: prod.bikeModel,
        price: Number(prod.wholesalePrice),
        costPrice: Number(prod.costPrice),
        groupCode: _req.nextUrl.searchParams.has("group") ? (await db.execute(sql`select ${currentGroup(sql`${id}`)} as code`)).rows[0]?.code ?? "none" : undefined,
        batches: (await db.execute(sql`select remaining,cost,source from inventory_batches where product_id=${id} and remaining>0 order by id`)).rows,
        retailPrice: Number(prod.retailPrice),
        totalStock: prod.totalStock,
        lowStockThreshold: prod.lowStockThreshold,
        unit: prod.unit,
        imageUrl: prod.imageUrl || '/logo.png',
        status: prod.totalStock <= 0 ? 'Out of Stock' : prod.totalStock <= prod.lowStockThreshold ? 'Low Stock' : 'In Stock',
        isFixedRate: Boolean(prod.isFixedRate),
        salesPage, purchasePage,
        historySummary: {
          totalSoldQty:Number(sold.qty), totalSoldFreeQty:Number(sold.free), totalSalesAmount:Number(sold.amount),
          salesCount:salesPage.totalCount, latestRate:Number(bought.latest ?? prod.costPrice),
          totalPurchasedQty:Number(bought.qty), totalPurchasedFreeQty:Number(bought.free), totalPurchaseAmount:Number(bought.amount),
          purchasesCount:purchasePage.totalCount,
        },
        salesHistory: activeSales.map((s) => ({
          id: s.id,
          invoiceNumber: s.invoiceNumber,
          customerName: s.customerName,
          customerCity: s.customerCity,
          branchId: s.branchId,
          quantity: Number(s.quantity || 0),
          freeQuantity: Number(s.freeQuantity || 0),
          unitRate: Number(s.unitRate || 0),
          lineTotal: Number(s.lineTotal || 0),
          date: s.date.toISOString(),
        })),
        purchaseHistory: purchaseRows.map((p) => ({
          id: p.id,
          invoiceNumber: p.invoiceNumber,
          vendorName: p.vendorName,
          branchId: p.branchId,
          quantity: Number(p.quantity || 0),
          freeQuantity: Number(p.freeQuantity || 0),
          purchaseRate: Number(p.purchaseRate || 0),
          lineTotal: Number(p.lineTotal || 0),
          date: p.date.toISOString(),
        })),
      },
    });
  } catch (error) {
    console.error('GET /api/products/[id] error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch product' },
      { status: 500 }
    );
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { id } = await params;
    const body = await req.json();

    return await financialChange('Product', id, authCheck.user.email, async (db) => {
      await db.select({ id: products.id }).from(products).where(eq(products.id, id)).for('update');
      const existing = await db.query.products.findFirst({
        where: eq(products.id, id),
      });

      if (!existing) {
        return NextResponse.json(
          { success: false, error: 'Product not found' },
          { status: 404 }
        );
      }

      const {
        name,
        brand,
        category,
        listingType,
        type,
        bikeModel,
        costPrice,
        retailPrice,
        wholesalePrice,
        lowStockThreshold,
        imageUrl,
        isFixedRate,
      } = body;

      const resolvedListingType = listingType !== undefined ? listingType : type;

      const count = body.totalStock === undefined ? existing.totalStock : Number(body.totalStock);
      if (!Number.isInteger(count)) return NextResponse.json({ success: false, error: 'Enter whole pieces.' }, { status: 400 });
      if (body.originalStock !== undefined && body.originalStock !== existing.totalStock)
        return NextResponse.json({ success: false, error: 'Stock changed. Refresh before saving.' }, { status: 409 });

      // Check if price changed to record history
      if (
        wholesalePrice !== undefined &&
        Number(wholesalePrice) !== Number(existing.wholesalePrice)
      ) {
        await db.insert(productPriceHistory).values({
          id: `ph_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          productId: id,
          oldCostPrice: existing.costPrice,
          newCostPrice: costPrice !== undefined ? String(costPrice) : existing.costPrice,
          oldWholesalePrice: existing.wholesalePrice,
          newWholesalePrice: String(wholesalePrice),
          oldRetailPrice: existing.retailPrice,
          newRetailPrice: retailPrice !== undefined ? String(retailPrice) : existing.retailPrice,
          reason: 'Product Edit Form Update',
        });
      }

      await db.execute(sql`select fifo_move(${id},'adjustment',${id},${count-existing.totalStock},${costPrice ?? existing.costPrice})`);
      // Update product
      await assignGroup(db,[id],body.groupCode);
      await db
        .update(products)
        .set({
          name: name !== undefined ? name : existing.name,
          brand: typeof brand === 'string' && brand.trim() ? brand.trim() : existing.brand,
          category: category !== undefined ? category : existing.category,
          listingType: resolvedListingType !== undefined ? resolvedListingType : existing.listingType,
          bikeModel: bikeModel !== undefined ? bikeModel : existing.bikeModel,
          costPrice: costPrice !== undefined ? String(costPrice) : existing.costPrice,
          retailPrice: retailPrice !== undefined ? String(retailPrice) : existing.retailPrice,
          wholesalePrice: wholesalePrice !== undefined ? String(wholesalePrice) : existing.wholesalePrice,
          totalStock: count,
          lowStockThreshold: lowStockThreshold !== undefined ? Number(lowStockThreshold) : existing.lowStockThreshold,
          status: count <= 0 ? 'Out of Stock' : count <= Number(lowStockThreshold ?? existing.lowStockThreshold) ? 'Low Stock' : 'In Stock',
          imageUrl: imageUrl !== undefined ? imageUrl : existing.imageUrl,
          isFixedRate: isFixedRate !== undefined ? Boolean(isFixedRate) : existing.isFixedRate,
          updatedAt: new Date(),
        })
        .where(eq(products.id, id));

      return NextResponse.json({
        success: true,
        message: 'Product updated successfully',
      });
    });
  } catch (error) {
    console.error('PUT /api/products/[id] error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to update product' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authCheck = await requireAdmin();
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { id } = await params;
    await financialChange('Product', id, authCheck.user.email, tx => tx.delete(products).where(eq(products.id, id)));
    return NextResponse.json({
      success: true,
      message: 'Product deleted successfully',
    });
  } catch (error) {
    console.error('DELETE /api/products/[id] error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to delete product' },
      { status: 500 }
    );
  }
}
