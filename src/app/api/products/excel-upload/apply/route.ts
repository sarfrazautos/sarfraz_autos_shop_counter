import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { getTxDb } from '@/db';
import { branches, productPriceHistory, products, tradeSchemes } from '@/schema';
import { desc, eq } from 'drizzle-orm';
import { assignGroup, GroupError } from '@/lib/product-groups';

interface ApplyItem {
  existingProductId?: string | null;
  sku: string;
  name: string;
  bikeModel: string;
  category: string;
  price: number;
  qtyScheme?: number;
  focScheme?: number;
}

export async function POST(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const body = await req.json();
    const groupCode = body.groupCode ?? "keep";
    const preserveExisting = groupCode !== "keep" && body.updateExisting !== true;
    const items: ApplyItem[] = Array.isArray(body.items) ? body.items : [];
    const targetField: 'wholesale' | 'retail' | 'cost' =
      body.targetField === 'retail' || body.targetField === 'cost' ? body.targetField : 'wholesale';
    const syncRetailWithWholesale = Boolean(body.syncRetailWithWholesale);
    const syncSchemes = body.syncSchemes !== false;

    if (items.length === 0) {
      return NextResponse.json(
        { success: false, error: 'No items selected to apply' },
        { status: 400 }
      );
    }

    if (items.some(i => !i?.sku?.trim() || !i.name?.trim() || !Number.isFinite(i.price) || i.price < 0.01 || Number(i.price.toFixed(2)) !== i.price)
      || new Set(items.map(i => i.sku.trim().toLowerCase())).size !== items.length) {
      return NextResponse.json({ success: false, error: 'Check missing names, duplicate codes and invalid prices.' }, { status: 400 });
    }

    return await getTxDb().transaction(async (db) => {
      const [existingRows, activeSchemeRows] = await Promise.all([
        db
          .select({
            id: products.id,
            sku: products.sku,
            costPrice: products.costPrice,
            wholesalePrice: products.wholesalePrice,
            retailPrice: products.retailPrice,
          })
          .from(products),
        db
          .select({
            id: tradeSchemes.id,
            productId: tradeSchemes.productId,
            buyQuantity: tradeSchemes.buyQuantity,
            freeQuantity: tradeSchemes.freeQuantity,
          })
          .from(tradeSchemes)
          .where(eq(tradeSchemes.status, 'Active'))
          .orderBy(desc(tradeSchemes.createdAt)),
      ]);

      const bySku = new Map(existingRows.map((p) => [p.sku.trim().toLowerCase(), p]));
      const activeSchemeByProductId = new Map<string, (typeof activeSchemeRows)[number]>();
      for (const s of activeSchemeRows) {
        if (!activeSchemeByProductId.has(s.productId)) {
          activeSchemeByProductId.set(s.productId, s);
        }
      }

      const now = new Date();
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
      const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
      const tsSuffix = Date.now().toString(36).toUpperCase();

      let insertedCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;
      let schemesCreatedCount = 0;
      let schemesUpdatedCount = 0;

      const historyBatch: Array<typeof productPriceHistory.$inferInsert> = [];
      const newProductsBatch: Array<typeof products.$inferInsert> = [];
      const newSchemesBatch: Array<typeof tradeSchemes.$inferInsert> = [];

      const groupIds:string[] = [];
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
        if (groupCode !== "keep" && item.existingProductId !== undefined && item.existingProductId !== (existing?.id ?? null))
          throw new GroupError("Products changed since preview. Refresh the file comparison.");
        const itemName = String(item.name || skuTrimmed).trim().slice(0, 255);
        let resolvedProductId: string;

        if (!existing) {
          const newProductId = `PRD-${tsSuffix}-${i + 1}`;
          resolvedProductId = newProductId;
          const wholesaleStr = targetField === 'wholesale' ? priceStr : '0.00';
          const retailStr =
            targetField === 'retail' || (targetField === 'wholesale' && syncRetailWithWholesale)
              ? priceStr
              : '0.00';
          const costStr = targetField === 'cost' ? priceStr : '0.00';

          newProductsBatch.push({
            id: newProductId,
            sku: skuTrimmed,
            name: itemName,
            brand: groupCode === "keep" ? "Crown" : "Unspecified",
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
          resolvedProductId = existing.id;
          if (preserveExisting) {
            groupIds.push(existing.id);
            continue;
          }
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
            changedByUserId: authCheck.user.email || 'admin',
            createdAt: now,
          });
          updatedCount++;
        }

        groupIds.push(resolvedProductId);
        if (syncSchemes) {
          const buyQty = Math.max(0, Math.floor(Number(item.qtyScheme) || 0));
          const freeQty = Math.max(0, Math.floor(Number(item.focScheme) || 0));
          if (buyQty > 0 && freeQty > 0) {
            const schemeTitle = `Buy ${buyQty} ${itemName} — Get ${freeQty} Free`;
            const existingScheme = activeSchemeByProductId.get(resolvedProductId);
            if (existingScheme) {
              if (
                existingScheme.buyQuantity !== buyQty ||
                existingScheme.freeQuantity !== freeQty
              ) {
                await db
                  .update(tradeSchemes)
                  .set({
                    title: schemeTitle,
                    schemeType: 'buy_x_get_y',
                    buyQuantity: buyQty,
                    freeQuantity: freeQty,
                    netSchemeRate: null,
                    remarks: 'Updated via Excel Upload',
                  })
                  .where(eq(tradeSchemes.id, existingScheme.id));
                existingScheme.buyQuantity = buyQty;
                existingScheme.freeQuantity = freeQty;
                schemesUpdatedCount++;
              }
            } else {
              const schemeId = `SCH-${tsSuffix}-${i + 1}`;
              newSchemesBatch.push({
                id: schemeId,
                productId: resolvedProductId,
                title: schemeTitle,
                schemeType: 'buy_x_get_y',
                buyQuantity: buyQty,
                freeQuantity: freeQty,
                netSchemeRate: null,
                applicableTier: 'Wholesale Only',
                validFrom: monthStart,
                validTo: monthEnd,
                status: 'Active',
                remarks: 'Synced via Excel Upload',
                createdAt: now,
              });
              activeSchemeByProductId.set(resolvedProductId, {
                id: schemeId,
                productId: resolvedProductId,
                buyQuantity: buyQty,
                freeQuantity: freeQty,
              });
              schemesCreatedCount++;
            }
          }
        }
      }

      if (newProductsBatch.length > 0) {
        await db.insert(products).values(newProductsBatch);
      }
      if (historyBatch.length > 0) {
        await db.insert(productPriceHistory).values(historyBatch);
      }
      if (newSchemesBatch.length > 0) {
        await db.insert(tradeSchemes).values(newSchemesBatch);
      }

      const assigned = await assignGroup(db,groupIds,groupCode);
      const schemeSummary =
        syncSchemes && (schemesCreatedCount > 0 || schemesUpdatedCount > 0)
          ? ` Schemes: ${schemesCreatedCount} new, ${schemesUpdatedCount} updated.`
          : '';

      return NextResponse.json({
        success: true,
        insertedCount,
        updatedCount,
        skippedCount,
        schemesCreatedCount,
        schemesUpdatedCount,
        message: `Applied ${insertedCount} new products and ${updatedCount} price updates.${schemeSummary}` +
          (groupCode==="keep" ? "" : ` Group assignments changed: ${assigned}.`),
      });
    });
  } catch (error) {
    if (error instanceof GroupError) return NextResponse.json({success:false,error:error.message},{status:409});
    console.error('POST /api/products/excel-upload/apply error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to apply Excel product changes' },
      { status: 500 }
    );
  }
}
