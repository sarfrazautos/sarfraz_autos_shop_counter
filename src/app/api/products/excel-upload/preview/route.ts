import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { products } from '@/schema';

interface PreviewRequestItem {
  sku: string;
  price: number;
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

    const existingRows = await db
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
      .from(products);

    const bySku = new Map(
      existingRows.map((p) => [p.sku.trim().toLowerCase(), p])
    );

    const results = items.map((item) => {
      const normalizedSku = String(item.sku || '').trim().toLowerCase();
      const existing = bySku.get(normalizedSku);
      const incomingPrice = Math.round((Number(item.price) || 0) * 100) / 100;

      if (!existing) {
        return {
          sku: item.sku,
          status: 'new' as const,
          incomingPrice,
          currentPrice: null,
          existingProductId: null,
          existingName: null,
          imageUrl: '',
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

      return {
        sku: item.sku,
        status: isChanged ? ('price_changed' as const) : ('same_price' as const),
        incomingPrice,
        currentPrice,
        existingProductId: existing.id,
        existingName: existing.name,
        imageUrl: existing.imageUrl && existing.imageUrl !== '/logo.png' ? existing.imageUrl : '',
      };
    });

    const summary = {
      total: results.length,
      newCount: results.filter((r) => r.status === 'new').length,
      priceChangedCount: results.filter((r) => r.status === 'price_changed').length,
      samePriceCount: results.filter((r) => r.status === 'same_price').length,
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
