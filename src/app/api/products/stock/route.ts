import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getTxDb } from '@/db';
import { products } from '@/schema';
import { eq, sql } from 'drizzle-orm';

const stockAdjustSchema = z
  .object({
    productId: z.string().trim().min(1, 'Product ID is required').max(50),
    newQuantity: z.coerce.number().int().min(0).max(1_000_000).optional(),
    quantityChange: z.coerce.number().int().min(-1_000_000).max(1_000_000).optional(),
    reason: z.string().trim().max(300).optional(),
  })
  .refine(
    (d) => d.newQuantity !== undefined || d.quantityChange !== undefined,
    'Must provide either newQuantity or quantityChange'
  );

export async function POST(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const body = await req.json();
    const parsed = stockAdjustSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid stock adjustment payload' },
        { status: 400 }
      );
    }

    const { productId, newQuantity, quantityChange } = parsed.data;
    const branchId = 'main';

    let totalStock = 0;
    let newStatus = 'In Stock';

    await getTxDb().transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM products WHERE id = ${productId} FOR UPDATE`);
      const current = await tx.query.products.findFirst({ where: eq(products.id, productId) });
      if (!current) throw new Error('Product no longer exists');
      totalStock = newQuantity ?? current.totalStock + (quantityChange ?? 0);
      const lowStockThreshold = current.lowStockThreshold;
      newStatus =
        totalStock <= 0
          ? 'Out of Stock'
          : totalStock <= lowStockThreshold
          ? 'Low Stock'
          : 'In Stock';

      await tx
        .update(products)
        .set({
          totalStock,
          status: newStatus,
          updatedAt: new Date(),
        })
        .where(eq(products.id, productId));
    });

    return NextResponse.json({
      success: true,
      data: {
        productId,
        branchId,
        branchStock: totalStock,
        totalStock,
        status: newStatus,
      },
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'Product no longer exists') {
      return NextResponse.json({ success: false, error: error.message }, { status: 404 });
    }
    console.error('POST /api/products/stock error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to update product stock' },
      { status: 500 }
    );
  }
}
