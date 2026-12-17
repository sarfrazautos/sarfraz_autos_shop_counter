import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { branches, productBranchStock, productPriceHistory, products } from '@/schema';
import { eq } from 'drizzle-orm';

interface ApplyItem {
  sku: string;
  name: string;
  bikeModel: string;
  category: string;
  price: number;
}

export async function POST(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const body = await req.json();
    const items: ApplyItem[] = Array.isArray(body.items) ? body.items : [];
    const targetField: 'wholesale' | 'retail' | 'cost' =
      body.targetField === 'retail' || body.targetField === 'cost' ? body.targetField : 'wholesale';
    const syncRetailWithWholesale = Boolean(body.syncRetailWithWholesale);

    if (items.length === 0) {
      return NextResponse.json(
        { success: false, error: 'No items selected to apply' },
        { status: 400 }
      );
    }

    const [existingRows, activeBranches] = await Promise.all([
      db
        .select({
          id: products.id,
          sku: products.sku,
          costPrice: products.costPrice,
          wholesalePrice: products.wholesalePrice,
          retailPrice: products.retailPrice,
        })
        .from(products),
      db.select({ id: branches.id }).from(branches).where(eq(branches.isActive, true)),
    ]);

    const bySku = new Map(existingRows.map((p) => [p.sku.trim().toLowerCase(), p]));
    const now = new Date();
    const tsSuffix = Date.now().toString(36).toUpperCase();

    let insertedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;

    const historyBatch: Array<typeof productPriceHistory.$inferInsert> = [];
    const newProductsBatch: Array<typeof products.$inferInsert> = [];
    const branchStockBatch: Array<typeof productBranchStock.$inferInsert> = [];

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const skuTrimmed = String(item.sku || '').trim();
      if (!skuTrimmed) {
        skippedCount++;
        continue;
      }

      const normalizedSku = skuTrimmed.toLowerCase();
      const priceNum = Math.max(0, Number(item.price) || 0);
      const priceStr = priceNum.toFixed(2);
      const existing = bySku.get(normalizedSku);

      if (!existing) {
        const newProductId = `PRD-${tsSuffix}-${i + 1}`;
        const wholesaleStr = targetField === 'wholesale' ? priceStr : '0.00';
        const retailStr =
          targetField === 'retail' || (targetField === 'wholesale' && syncRetailWithWholesale)
            ? priceStr
            : '0.00';
        const costStr = targetField === 'cost' ? priceStr : '0.00';

        newProductsBatch.push({
          id: newProductId,
          sku: skuTrimmed,
          name: String(item.name || skuTrimmed).trim().slice(0, 255),
          brand: 'Crown',
          category: String(item.category || 'General').trim().slice(0, 100),
          listingType: 'Wholesale',
          bikeModel: String(item.bikeModel || 'Universal').trim().slice(0, 100),
          costPrice: costStr,
          wholesalePrice: wholesaleStr,
          retailPrice: retailStr,
          totalStock: 0,
          lowStockThreshold: 15,
          unit: 'Pcs',
          imageUrl: '',
          status: 'Out of Stock',
          createdAt: now,
          updatedAt: now,
        });

        for (const b of activeBranches) {
          branchStockBatch.push({
            id: `PBS-${newProductId}-${b.id}`,
            productId: newProductId,
            branchId: b.id,
            stockQuantity: 0,
            updatedAt: now,
          });
        }

        // Prevent duplicate SKUs within the same uploaded sheet
        bySku.set(normalizedSku, {
          id: newProductId,
          sku: skuTrimmed,
          costPrice: costStr,
          wholesalePrice: wholesaleStr,
          retailPrice: retailStr,
        });
        insertedCount++;
      } else {
        const updatePayload: Record<string, unknown> = { updatedAt: now };
        if (targetField === 'retail') {
          updatePayload.retailPrice = priceStr;
        } else if (targetField === 'cost') {
          updatePayload.costPrice = priceStr;
        } else {
          updatePayload.wholesalePrice = priceStr;
          if (syncRetailWithWholesale) {
            updatePayload.retailPrice = priceStr;
          }
        }

        await db.update(products).set(updatePayload).where(eq(products.id, existing.id));

        historyBatch.push({
          id: `HIST-${tsSuffix}-${i + 1}-${Math.random().toString(36).slice(2, 6)}`,
          productId: existing.id,
          oldCostPrice: existing.costPrice,
          newCostPrice: targetField === 'cost' ? priceStr : existing.costPrice,
          oldWholesalePrice: existing.wholesalePrice,
          newWholesalePrice: targetField === 'wholesale' ? priceStr : existing.wholesalePrice,
          oldRetailPrice: existing.retailPrice,
          newRetailPrice:
            targetField === 'retail' || (targetField === 'wholesale' && syncRetailWithWholesale)
              ? priceStr
              : existing.retailPrice,
          reason: `Excel Product Upload (${targetField})`,
          changedByUserId: 'admin@sarfrazautos-counter.com',
          createdAt: now,
        });
        updatedCount++;
      }
    }

    if (newProductsBatch.length > 0) {
      await db.insert(products).values(newProductsBatch);
    }
    if (branchStockBatch.length > 0) {
      await db.insert(productBranchStock).values(branchStockBatch);
    }
    if (historyBatch.length > 0) {
      await db.insert(productPriceHistory).values(historyBatch);
    }

    return NextResponse.json({
      success: true,
      insertedCount,
      updatedCount,
      skippedCount,
      message: `Applied ${insertedCount} new products and ${updatedCount} price updates.`,
    });
  } catch (error) {
    console.error('POST /api/products/excel-upload/apply error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to apply Excel product changes' },
      { status: 500 }
    );
  }
}
