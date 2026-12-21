import crypto from 'node:crypto';
import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db, getTxDb } from '@/db';
import { products, productBranchStock, branches } from '@/schema';
import { eq, and, sql } from 'drizzle-orm';

const stockAdjustSchema = z
  .object({
    productId: z.string().trim().min(1, 'Product ID is required').max(50),
    branchId: z.string().trim().min(1, 'Branch ID is required').max(50),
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

    const { productId, branchId, newQuantity, quantityChange } = parsed.data;

    const [product, branch] = await Promise.all([
      db.query.products.findFirst({ where: eq(products.id, productId) }),
      db.query.branches.findFirst({ where: eq(branches.id, branchId) }),
    ]);

    if (!product) {
      return NextResponse.json({ success: false, error: 'Product not found' }, { status: 404 });
    }
    if (!branch) {
      return NextResponse.json({ success: false, error: 'Branch not found' }, { status: 404 });
    }

    let updatedQuantity = 0;
    let totalStock = 0;
    let newStatus = 'In Stock';

    await getTxDb().transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM products WHERE id = ${productId} FOR UPDATE`);
      const existingBranchStock = await tx.query.productBranchStock.findFirst({
        where: and(eq(productBranchStock.productId, productId), eq(productBranchStock.branchId, branchId)),
      });

      if (newQuantity !== undefined) {
        updatedQuantity = Math.max(0, newQuantity);
      } else {
        const current = existingBranchStock ? existingBranchStock.stockQuantity : 0;
        updatedQuantity = Math.max(0, current + (quantityChange ?? 0));
      }

      if (existingBranchStock) {
        await tx
          .update(productBranchStock)
          .set({
            stockQuantity: updatedQuantity,
            updatedAt: new Date(),
          })
          .where(eq(productBranchStock.id, existingBranchStock.id));
      } else {
        await tx.insert(productBranchStock).values({
          id: `PBS-${crypto.randomUUID().slice(0, 12)}`,
          productId,
          branchId,
          stockQuantity: updatedQuantity,
          updatedAt: new Date(),
        });
      }

      const allBranchStocks = await tx.query.productBranchStock.findMany({
        where: eq(productBranchStock.productId, productId),
      });

      totalStock = allBranchStocks.reduce((sum, bs) => sum + bs.stockQuantity, 0);
      const lowStockThreshold = product.lowStockThreshold ?? 15;
      newStatus =
        totalStock === 0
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
        branchStock: updatedQuantity,
        totalStock,
        status: newStatus,
      },
    });
  } catch (error) {
    console.error('POST /api/products/stock error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to update product stock' },
      { status: 500 }
    );
  }
}
