import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { products, tradeSchemes } from '@/schema';
import { desc, eq } from 'drizzle-orm';

interface PreviewRequestItem {
  sku: string;
  price: number;
  qtyScheme?: number;
  focScheme?: number;
}

export async function POST(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const body = await req.json();
    const items: PreviewRequestItem[] = Array.isArray(body.items) ? body.items : [];
    const targetField: 'wholesale' | 'retail' | 'cost' =
      body.targetField === 'retail' || body.targetField === 'cost' ? body.targetField : 'wholesale';

    if (items.length === 0) {
      return NextResponse.json(
        { success: false, error: 'No items provided for preview' },
        { status: 400 }
      );
    }

    const [existingRows, activeSchemeRows] = await Promise.all([
      db
        .select({
          id: products.id,
          sku: products.sku,
          name: products.name,
          bikeModel: products.bikeModel,
          category: products.category,
          costPrice: products.costPrice,
          wholesalePrice: products.wholesalePrice,
          retailPrice: products.retailPrice,
          imageUrl: products.imageUrl,
        })
        .from(products),
      db
        .select({
          id: tradeSchemes.id,
          productId: tradeSchemes.productId,
          schemeType: tradeSchemes.schemeType,
          buyQuantity: tradeSchemes.buyQuantity,
          freeQuantity: tradeSchemes.freeQuantity,
          netSchemeRate: tradeSchemes.netSchemeRate,
          title: tradeSchemes.title,
        })
        .from(tradeSchemes)
        .where(eq(tradeSchemes.status, 'Active'))
        .orderBy(desc(tradeSchemes.createdAt)),
    ]);

    const bySku = new Map(
      existingRows.map((p) => [p.sku.trim().toLowerCase(), p])
    );
    const activeSchemeByProductId = new Map<string, (typeof activeSchemeRows)[number]>();
    for (const s of activeSchemeRows) {
      if (!activeSchemeByProductId.has(s.productId)) {
        activeSchemeByProductId.set(s.productId, s);
      }
    }

    const results = items.map((item) => {
      const normalizedSku = String(item.sku || '').trim().toLowerCase();
      const existing = bySku.get(normalizedSku);
      const incomingPrice = Math.round((Number(item.price) || 0) * 100) / 100;
      const buyQty = Math.max(0, Math.floor(Number(item.qtyScheme) || 0));
      const freeQty = Math.max(0, Math.floor(Number(item.focScheme) || 0));
      const hasIncomingScheme = buyQty > 0 && freeQty > 0;
      const incomingScheme = hasIncomingScheme
        ? { buyQuantity: buyQty, freeQuantity: freeQty }
        : null;

      if (!existing) {
        return {
          sku: item.sku,
          status: 'new' as const,
          incomingPrice,
          currentPrice: null,
          existingProductId: null,
          existingName: null,
          imageUrl: '',
          schemeStatus: hasIncomingScheme ? ('new_scheme' as const) : ('none' as const),
          currentScheme: null,
          incomingScheme,
        };
      }

      const currentPriceRaw =
        targetField === 'retail'
          ? Number(existing.retailPrice)
          : targetField === 'cost'
            ? Number(existing.costPrice)
            : Number(existing.wholesalePrice);
      const currentPrice = Math.round(currentPriceRaw * 100) / 100;
      const isChanged = Math.abs(currentPrice - incomingPrice) >= 0.01;

      const activeScheme = activeSchemeByProductId.get(existing.id) || null;
      const currentScheme = activeScheme
        ? {
            id: activeScheme.id,
            buyQuantity: activeScheme.buyQuantity,
            freeQuantity: activeScheme.freeQuantity,
            title: activeScheme.title,
          }
        : null;

      let schemeStatus: 'new_scheme' | 'scheme_changed' | 'same_scheme' | 'none' = 'none';
      if (hasIncomingScheme) {
        if (!activeScheme) {
          schemeStatus = 'new_scheme';
        } else if (
          activeScheme.buyQuantity !== buyQty ||
          activeScheme.freeQuantity !== freeQty
        ) {
          schemeStatus = 'scheme_changed';
        } else {
          schemeStatus = 'same_scheme';
        }
      }

      return {
        sku: item.sku,
        status: isChanged ? ('price_changed' as const) : ('same_price' as const),
        incomingPrice,
        currentPrice,
        existingProductId: existing.id,
        existingName: existing.name,
        imageUrl: existing.imageUrl && existing.imageUrl !== '/logo.png' ? existing.imageUrl : '',
        schemeStatus,
        currentScheme,
        incomingScheme,
      };
    });

    const summary = {
      total: results.length,
      newCount: results.filter((r) => r.status === 'new').length,
      priceChangedCount: results.filter((r) => r.status === 'price_changed').length,
      samePriceCount: results.filter((r) => r.status === 'same_price').length,
      schemeNewCount: results.filter((r) => r.schemeStatus === 'new_scheme').length,
      schemeChangedCount: results.filter((r) => r.schemeStatus === 'scheme_changed').length,
      schemeSameCount: results.filter((r) => r.schemeStatus === 'same_scheme').length,
    };

    return NextResponse.json({
      success: true,
      summary,
      results,
    });
  } catch (error) {
    console.error('POST /api/products/excel-upload/preview error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to compare Excel products with database' },
      { status: 500 }
    );
  }
}
