import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import {
  products,
  productBranchStock,
  productPriceHistory,
  orderItems,
  orders,
  purchaseItems,
  purchases,
} from '@/schema';
import { desc, eq } from 'drizzle-orm';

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
        branchStock: true,
      },
    });

    if (!prod) {
      return NextResponse.json(
        { success: false, error: 'Product not found' },
        { status: 404 }
      );
    }

    const branchesList = prod.branchStock.map((bs) => ({
      branchId: bs.branchId as 'main' | 'branch-2' | 'branch-3',
      branchName:
        bs.branchId === 'main'
          ? '1st Branch (Saddar)'
          : bs.branchId === 'branch-2'
          ? '2nd Branch (Gulshan)'
          : '3rd Branch (DHA)',
      stock: bs.stockQuantity,
    }));

    // Fetch Party-wise Sales History & Vendor Purchase History dynamically
    const [salesRows, purchaseRows] = await Promise.all([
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
        .where(eq(orderItems.productId, id))
        .orderBy(desc(orders.createdAt))
        .limit(100),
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
        .where(eq(purchaseItems.productId, id))
        .orderBy(desc(purchases.purchaseDate))
        .limit(100),
    ]);

    const activeSales = salesRows.filter((s) => s.orderStatus !== 'Cancelled');
    const totalSoldQty = activeSales.reduce((s, r) => s + Number(r.quantity || 0), 0);
    const totalSoldFreeQty = activeSales.reduce((s, r) => s + Number(r.freeQuantity || 0), 0);
    const totalSalesAmount = activeSales.reduce((s, r) => s + Number(r.lineTotal || 0), 0);

    const totalPurchasedQty = purchaseRows.reduce((s, r) => s + Number(r.quantity || 0), 0);
    const totalPurchasedFreeQty = purchaseRows.reduce((s, r) => s + Number(r.freeQuantity || 0), 0);
    const totalPurchaseAmount = purchaseRows.reduce((s, r) => s + Number(r.lineTotal || 0), 0);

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
        retailPrice: Number(prod.retailPrice),
        totalStock: prod.totalStock,
        lowStockThreshold: prod.lowStockThreshold,
        unit: prod.unit,
        imageUrl: prod.imageUrl || '/logo.png',
        status: prod.status,
        isFixedRate: Boolean(prod.isFixedRate),
        branches: branchesList,
        historySummary: {
          totalSoldQty,
          totalSoldFreeQty,
          totalSalesAmount,
          salesCount: activeSales.length,
          totalPurchasedQty,
          totalPurchasedFreeQty,
          totalPurchaseAmount,
          purchasesCount: purchaseRows.length,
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
      totalStock,
      lowStockThreshold,
      status,
      imageUrl,
      isFixedRate,
      saddarStock,
      gulshanStock,
      dhaStock,
    } = body;

    const resolvedListingType = listingType !== undefined ? listingType : type;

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

    // Update product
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
        totalStock: totalStock !== undefined ? Number(totalStock) : existing.totalStock,
        lowStockThreshold: lowStockThreshold !== undefined ? Number(lowStockThreshold) : existing.lowStockThreshold,
        status: status !== undefined ? status : existing.status,
        imageUrl: imageUrl !== undefined ? imageUrl : existing.imageUrl,
        isFixedRate: isFixedRate !== undefined ? Boolean(isFixedRate) : existing.isFixedRate,
        updatedAt: new Date(),
      })
      .where(eq(products.id, id));

    // Update branch stocks if provided
    if (saddarStock !== undefined) {
      await db
        .insert(productBranchStock)
        .values({
          id: `pbs_${id}_main`,
          productId: id,
          branchId: 'main',
          stockQuantity: Number(saddarStock),
        })
        .onConflictDoUpdate({
          target: productBranchStock.id,
          set: { stockQuantity: Number(saddarStock), updatedAt: new Date() },
        });
    }

    if (gulshanStock !== undefined) {
      await db
        .insert(productBranchStock)
        .values({
          id: `pbs_${id}_branch-2`,
          productId: id,
          branchId: 'branch-2',
          stockQuantity: Number(gulshanStock),
        })
        .onConflictDoUpdate({
          target: productBranchStock.id,
          set: { stockQuantity: Number(gulshanStock), updatedAt: new Date() },
        });
    }

    if (dhaStock !== undefined) {
      await db
        .insert(productBranchStock)
        .values({
          id: `pbs_${id}_branch-3`,
          productId: id,
          branchId: 'branch-3',
          stockQuantity: Number(dhaStock),
        })
        .onConflictDoUpdate({
          target: productBranchStock.id,
          set: { stockQuantity: Number(dhaStock), updatedAt: new Date() },
        });
    }

    return NextResponse.json({
      success: true,
      message: 'Product updated successfully',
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
    await db.delete(products).where(eq(products.id, id));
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
