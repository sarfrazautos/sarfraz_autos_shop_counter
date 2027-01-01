import { financialChange } from '@/lib/financial-history';
import { requireAdmin, requirePermission } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { tradeSchemes, products } from '@/schema';
import { eq } from 'drizzle-orm';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authCheck = await requirePermission(req, 'trade-schemes');
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { id } = await params;
    const rows = await db
      .select({
        id: tradeSchemes.id,
        productId: tradeSchemes.productId,
        productName: products.name,
        productSku: products.sku,
        productCategory: products.category,
        productBikeModel: products.bikeModel,
        regularWholesalePrice: products.wholesalePrice,
        title: tradeSchemes.title,
        schemeType: tradeSchemes.schemeType,
        buyQuantity: tradeSchemes.buyQuantity,
        freeQuantity: tradeSchemes.freeQuantity,
        netSchemeRate: tradeSchemes.netSchemeRate,
        applicableTier: tradeSchemes.applicableTier,
        validFrom: tradeSchemes.validFrom,
        validTo: tradeSchemes.validTo,
        status: tradeSchemes.status,
        remarks: tradeSchemes.remarks,
      })
      .from(tradeSchemes)
      .leftJoin(products, eq(tradeSchemes.productId, products.id))
      .where(eq(tradeSchemes.id, id))
      .limit(1);

    if (rows.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Trade scheme not found' },
        { status: 404 }
      );
    }

    const r = rows[0];
    return NextResponse.json({
      success: true,
      data: {
        id: r.id,
        productId: r.productId,
        productName: r.productName,
        productSku: r.productSku,
        category: r.productCategory,
        bikeModel: r.productBikeModel,
        regularWholesalePrice: Number(r.regularWholesalePrice || 0),
        title: r.title,
        type: r.schemeType as 'buy_x_get_y' | 'net_rate',
        buyQuantity: r.buyQuantity,
        freeQuantity: r.freeQuantity,
        netSchemeRate: r.netSchemeRate ? Number(r.netSchemeRate) : null,
        applicableTier: r.applicableTier,
        validFrom: r.validFrom.toISOString().split('T')[0],
        validTo: r.validTo.toISOString().split('T')[0],
        status: r.status as 'Active' | 'Paused' | 'Expired',
        remarks: r.remarks || '',
      },
    });
  } catch (error) {
    console.error('GET /api/trade-schemes/[id] error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch trade scheme' },
      { status: 500 }
    );
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authCheck = await requirePermission(req, 'trade-schemes');
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { id } = await params;
    const body = await req.json();

    const existing = await db.query.tradeSchemes.findFirst({
      where: eq(tradeSchemes.id, id),
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'Trade scheme not found' },
        { status: 404 }
      );
    }

    const {
      productId,
      title,
      type,
      buyQuantity,
      freeQuantity,
      netSchemeRate,
      applicableTier,
      validFrom,
      validTo,
      status,
      remarks,
    } = body;

    const updatePayload: Record<string, any> = {};

    if (productId !== undefined && typeof productId === 'string' && productId.trim()) {
      const targetProduct = await db.query.products.findFirst({
        where: eq(products.id, productId.trim()),
        columns: { id: true },
      });
      if (!targetProduct) {
        return NextResponse.json(
          { success: false, error: 'Selected product not found' },
          { status: 400 }
        );
      }
      updatePayload.productId = productId.trim();
    }

    if (title !== undefined) {
      if (typeof title !== 'string' || !title.trim()) {
        return NextResponse.json(
          { success: false, error: 'Scheme title is required' },
          { status: 400 }
        );
      }
      updatePayload.title = title.trim();
    }

    if (type !== undefined) {
      if (type !== 'buy_x_get_y' && type !== 'net_rate') {
        return NextResponse.json(
          { success: false, error: 'Invalid scheme type' },
          { status: 400 }
        );
      }
      updatePayload.schemeType = type;
      if (type === 'buy_x_get_y') {
        updatePayload.netSchemeRate = null;
      }
    }

    if (buyQuantity !== undefined) {
      const parsedBuy = parseInt(String(buyQuantity), 10);
      if (Number.isNaN(parsedBuy) || parsedBuy < 1) {
        return NextResponse.json(
          { success: false, error: 'Buy quantity must be at least 1' },
          { status: 400 }
        );
      }
      updatePayload.buyQuantity = parsedBuy;
    }

    if (freeQuantity !== undefined) {
      const parsedFree = parseInt(String(freeQuantity), 10);
      if (Number.isNaN(parsedFree) || parsedFree < 0) {
        return NextResponse.json(
          { success: false, error: 'Free quantity cannot be negative' },
          { status: 400 }
        );
      }
      updatePayload.freeQuantity = parsedFree;
    }

    if (netSchemeRate !== undefined) {
      if (netSchemeRate === null || netSchemeRate === '') {
        updatePayload.netSchemeRate = null;
      } else {
        const parsedRate = Number(netSchemeRate);
        if (!Number.isFinite(parsedRate) || parsedRate <= 0) {
          return NextResponse.json(
            { success: false, error: 'Net scheme rate must be greater than 0' },
            { status: 400 }
          );
        }
        updatePayload.netSchemeRate = parsedRate.toFixed(2);
      }
    }

    if (applicableTier !== undefined) updatePayload.applicableTier = applicableTier;

    if (validFrom !== undefined) {
      const parsedFrom = new Date(validFrom);
      if (Number.isNaN(parsedFrom.getTime())) {
        return NextResponse.json(
          { success: false, error: 'Invalid start date' },
          { status: 400 }
        );
      }
      updatePayload.validFrom = parsedFrom;
    }

    if (validTo !== undefined) {
      const parsedTo = new Date(validTo);
      if (Number.isNaN(parsedTo.getTime())) {
        return NextResponse.json(
          { success: false, error: 'Invalid end date' },
          { status: 400 }
        );
      }
      updatePayload.validTo = parsedTo;
    }

    if (status !== undefined) {
      if (status !== 'Active' && status !== 'Paused' && status !== 'Expired') {
        return NextResponse.json(
          { success: false, error: 'Invalid status' },
          { status: 400 }
        );
      }
      updatePayload.status = status;
    }

    if (remarks !== undefined) updatePayload.remarks = String(remarks);

    await financialChange('Trade scheme', id, authCheck.user.email, tx =>
      tx.update(tradeSchemes).set(updatePayload).where(eq(tradeSchemes.id, id)));

    return NextResponse.json({
      success: true,
      message: 'Trade scheme updated successfully',
    });
  } catch (error) {
    console.error('PUT /api/trade-schemes/[id] error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to update trade scheme' },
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

    const existing = await db.query.tradeSchemes.findFirst({
      where: eq(tradeSchemes.id, id),
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'Trade scheme not found' },
        { status: 404 }
      );
    }

    await financialChange('Trade scheme', id, authCheck.user.email, tx => tx.delete(tradeSchemes).where(eq(tradeSchemes.id, id)));

    return NextResponse.json({
      success: true,
      message: 'Trade scheme deleted successfully',
    });
  } catch (error) {
    console.error('DELETE /api/trade-schemes/[id] error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to delete trade scheme' },
      { status: 500 }
    );
  }
}
