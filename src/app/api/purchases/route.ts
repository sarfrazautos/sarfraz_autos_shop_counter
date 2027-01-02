import { purchasePaymentIssue } from "@/lib/payment-checks";
import { previousSave, saveOnce } from '@/lib/security/idempotency';
import { SHOP_LABEL } from '@/lib/branch-config';
import crypto from 'node:crypto';
import { requireAdmin } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import {
  purchases,
  purchaseItems,
  products,
  vendors,
  branches,
  vendorLedgerTransactions,
} from '@/schema';
import { sql, and, eq, desc, gte, lte, inArray } from 'drizzle-orm';
import { parseBackDateInput } from '@/lib/date-utils';
import { createPurchaseSchema } from '@/lib/purchases/purchase-validation';
import { rebuildVendorLedgerBalances } from '@/lib/vendors/recalculate-vendor-ledger';
import { recordBankTransaction } from '@/lib/bank-ledger';

export async function GET(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const pageSize = 12;
    const offset = (page - 1) * pageSize;

    const search = searchParams.get('search')?.trim();
    const vendorId = searchParams.get('vendorId');
    const paymentStatus = searchParams.get('status');
    const startDate = searchParams.get('startDate')?.trim();
    const endDate = searchParams.get('endDate')?.trim();

    const conditions = [];

    if (search) {
      conditions.push(
        sql`(${purchases.invoiceNumber} ILIKE ${`%${search}%`} OR ${purchases.vendorName} ILIKE ${`%${search}%`})`
      );
    }

    if (vendorId && vendorId !== 'all' && vendorId !== 'All') {
      conditions.push(eq(purchases.vendorId, vendorId));
    }


    if (paymentStatus && paymentStatus !== 'all' && paymentStatus !== 'All') {
      conditions.push(eq(purchases.paymentStatus, paymentStatus));
    }

    if (startDate) {
      const fromDt = new Date(`${startDate}T00:00:00.000+05:00`);
      if (!Number.isNaN(fromDt.getTime())) {
        conditions.push(gte(purchases.purchaseDate, fromDt));
      }
    }

    if (endDate) {
      const toDt = new Date(`${endDate}T23:59:59.999+05:00`);
      if (!Number.isNaN(toDt.getTime())) {
        conditions.push(lte(purchases.purchaseDate, toDt));
      }
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const countResult = await db
      .select({ count: sql<number>`count(*)`,
        amount: sql`coalesce(sum(${purchases.totalAmount}),0)`,
        due: sql`coalesce(sum(${purchases.balanceDue}),0)` })
      .from(purchases)
      .where(whereClause);

    const totalCount = Number(countResult[0]?.count || 0);
    const totalPages = Math.ceil(totalCount / pageSize);

    const purchaseRows = await db.query.purchases.findMany({
      where: whereClause,
      limit: pageSize,
      offset: offset,
      orderBy: [desc(purchases.purchaseDate), desc(purchases.id)],
      with: {
        items: true,
        branch: true,
      },
    });

    const formatted = purchaseRows.map((p) => ({
      id: p.id,
      invoiceNumber: p.invoiceNumber,
      vendorId: p.vendorId,
      vendorName: p.vendorName,
      branchId: p.branchId,
      branchName: SHOP_LABEL,
      branchShortName: SHOP_LABEL,
      subtotalAmount: parseFloat(p.subtotalAmount || p.totalAmount || '0'),
      discountMode: p.discountMode || 'percent',
      discountAmount: parseFloat(p.discountAmount || '0'),
      totalAmount: parseFloat(p.totalAmount || '0'),
      paidAmount: parseFloat(p.paidAmount || '0'),
      balanceDue: parseFloat(p.balanceDue || '0'),
      paymentStatus: p.paymentStatus,
      billAttachmentUrl: p.billAttachmentUrl,
      remarks: p.remarks,
      purchaseDate: p.purchaseDate,
      createdAt: p.createdAt,
      items: (p.items || []).map((it) => ({
        id: it.id,
        productId: it.productId,
        productName: it.productName,
        sku: it.sku,
        bikeModel: it.bikeModel,
        purchaseRate: parseFloat(it.purchaseRate || '0'),
        quantity: it.quantity,
        freeQuantity: it.freeQuantity,
        isNetScheme: it.isNetScheme,
        isFixedRate: Boolean((it as { isFixedRate?: boolean }).isFixedRate),
        schemeNote: it.schemeNote,
        lineTotal: parseFloat(it.lineTotal || '0'),
      })),
    }));

    return NextResponse.json({
      purchases: formatted,
      pagination: {
        amount: Number(countResult[0].amount),
        due: Number(countResult[0].due),
        page,
        pageSize,
        totalCount,
        totalPages,
      },
    });
  } catch (error: any) {
    console.error('Error fetching purchases:', error);
    return NextResponse.json({ error: 'Failed to fetch purchases' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const authCheck = await requireAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const body = await req.json();
    const saved = await previousSave(req, body, authCheck.user.email);
    if (saved) return saved;
    const parsed = createPurchaseSchema.safeParse(body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return NextResponse.json(
        { error: firstIssue?.message || 'Invalid purchase payload', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const {
      vendorId,
      invoiceNumber,
      items,
      paidAmount,
      paymentMode,
      bankAccountId,
      discountMode,
      discountInput,
      discountAmount,
      billAttachmentUrl,
      remarks,
      purchaseDate,
    } = parsed.data;
    const branchId = 'main';
    const effectivePurchaseDate = parseBackDateInput(purchaseDate);

    // 1. Pre-flight verify Vendor & Branch exist
    const [vendorRecord, branchRecord] = await Promise.all([
      db.query.vendors.findFirst({ where: eq(vendors.id, vendorId) }),
      db.query.branches.findFirst({ where: eq(branches.id, branchId) }),
    ]);

    if (!vendorRecord) {
      return NextResponse.json({ error: 'Selected vendor does not exist' }, { status: 404 });
    }
    if (!branchRecord) {
      return NextResponse.json({ error: 'Selected branch does not exist' }, { status: 400 });
    }

    // 2. Pre-flight resolve & verify every item against catalog products
    const providedIds = Array.from(new Set(items.map((it) => it.productId).filter((id): id is string => Boolean(id))));
    const needsLookup = items.some((it) => !it.productId);
    const catalogRows = needsLookup
      ? await db
          .select({ id: products.id, sku: products.sku, name: products.name, bikeModel: products.bikeModel })
          .from(products)
      : providedIds.length > 0
      ? await db
          .select({ id: products.id, sku: products.sku, name: products.name, bikeModel: products.bikeModel })
          .from(products)
          .where(inArray(products.id, providedIds))
      : [];

    const byId = new Map(catalogRows.map((p) => [p.id, p]));

    const purchaseId = `PO-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const billNumber = invoiceNumber?.trim() || `BILL-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

    // Check duplicate (vendorId, invoiceNumber)
    const duplicateBill = await db.query.purchases.findFirst({
      where: and(eq(purchases.vendorId, vendorId), eq(purchases.invoiceNumber, billNumber)),
      columns: { id: true },
    });
    if (duplicateBill) {
      return NextResponse.json(
        { error: `Purchase bill #${billNumber} already exists for vendor ${vendorRecord.name}.` },
        { status: 409 }
      );
    }

    let subtotal = 0;
    let discountableSubtotal = 0;
    const cleanItems: Array<{
      id: string;
      purchaseId: string;
      productId: string;
      productName: string;
      sku: string;
      bikeModel: string;
      purchaseRate: string;
      quantity: number;
      freeQuantity: number;
      isNetScheme: boolean;
      isFixedRate: boolean;
      schemeNote: string | null;
      lineTotal: string;
      totalReceivedQty: number;
    }> = [];

    for (let index = 0; index < items.length; index++) {
      const it = items[index];
      let matched = it.productId ? byId.get(it.productId) : undefined;

      if (!matched && !it.productId) {
        const skuLower = (it.sku || '').trim().toLowerCase();
        const nameLower = (it.productName || it.name || '').trim().toLowerCase();
        matched =
          catalogRows.find((p) => skuLower && p.sku.toLowerCase() === skuLower) ||
          catalogRows.find((p) => nameLower && p.name.toLowerCase() === nameLower);
      }

      if (!matched) {
        return NextResponse.json(
          {
            error: `Invalid or unknown catalog product at line ${index + 1} (${it.productName || it.sku || it.productId || 'Unknown'}).`,
          },
          { status: 400 }
        );
      }

      const lineTotal = Number((Number(it.purchaseRate.toFixed(2)) * it.quantity).toFixed(2));
      subtotal = Number((subtotal + lineTotal).toFixed(2));
      const itemFixed = Boolean(it.isFixedRate);
      if (!itemFixed) {
        discountableSubtotal = Number((discountableSubtotal + lineTotal).toFixed(2));
      }

      const schemeParts: string[] = [];
      if (it.discountPercent > 0) schemeParts.push(`${it.discountPercent}% Disc`);
      if (it.freeQuantity > 0) schemeParts.push(`+${it.freeQuantity} Free`);
      if (it.isNetScheme) schemeParts.push('Net Scheme');
      if (itemFixed) schemeParts.push('Fixed');

      cleanItems.push({
        id: `${purchaseId}-ITM-${index + 1}`,
        purchaseId,
        productId: matched.id,
        productName: matched.name,
        sku: matched.sku,
        bikeModel: matched.bikeModel,
        purchaseRate: it.purchaseRate.toFixed(2),
        quantity: it.quantity,
        freeQuantity: it.freeQuantity,
        isNetScheme: it.isNetScheme,
        isFixedRate: itemFixed,
        schemeNote: it.schemeNote || (schemeParts.length > 0 ? schemeParts.join(' • ') : null),
        lineTotal: lineTotal.toFixed(2),
        totalReceivedQty: it.quantity + it.freeQuantity,
      });
    }

    // 3. Server-side discount & total math
    let computedDiscount = 0;
    let rawDiscLabel = 0;
    if (discountMode === 'percent') {
      const pct = discountInput ?? 0;
      if (pct > 100) {
        return NextResponse.json({ error: 'Percentage discount cannot exceed 100%.' }, { status: 400 });
      }
      rawDiscLabel = pct;
      computedDiscount = Number(((discountableSubtotal * pct) / 100).toFixed(2));
    } else {
      const flat = discountAmount ?? discountInput ?? 0;
      if (flat > subtotal) {
        return NextResponse.json({ error: 'Discount amount cannot exceed bill subtotal.' }, { status: 400 });
      }
      rawDiscLabel = flat;
      computedDiscount = Number(flat.toFixed(2));
    }

    const netTotal = Math.max(0, Number((subtotal - computedDiscount).toFixed(2)));
    const paid = Number(paidAmount.toFixed(2));
    const issue = purchasePaymentIssue(paidAmount, netTotal, paymentMode, bankAccountId);
    if (issue) return NextResponse.json({ error: issue }, { status: 400 });

    const balanceDue = Math.max(0, Number((netTotal - paid).toFixed(2)));
    const paymentStatus = balanceDue <= 0 ? 'Paid' : paid > 0 ? 'Partial' : 'Unpaid';

    // Aggregate per-product stock additions in case same product appears on multiple lines
    const stockAgg = new Map<
      string,
      { totalQty: number; paidQty: number; billAmount: number; discountableBillAmount: number; latestRate: string }
    >();
    for (const it of cleanItems) {
      const prev = stockAgg.get(it.productId);
      const lineAmt = Number(it.purchaseRate) * it.quantity;
      stockAgg.set(it.productId, {
        totalQty: (prev?.totalQty || 0) + it.totalReceivedQty,
        paidQty: (prev?.paidQty || 0) + it.quantity,
        billAmount: (prev?.billAmount || 0) + lineAmt,
        discountableBillAmount: (prev?.discountableBillAmount || 0) + (it.isFixedRate ? 0 : lineAmt),
        latestRate: it.purchaseRate,
      });
    }

    const netBalanceDelta = Number((netTotal - paid).toFixed(2));
    const discNote =
      computedDiscount > 0
        ? ` | Disc: -Rs. ${computedDiscount.toLocaleString()} (${discountMode === 'percent' ? `${rawDiscLabel}%` : 'Flat'})`
        : '';

    const immediateVtxId = paid > 0 ? `VTX-${crypto.randomUUID().slice(0, 12)}` : null;
    const effectivePayMode = paymentMode;

    // 4. Execute all writes atomically in a single DB transaction with vendor row lock
    return await saveOnce(req, body, authCheck.user.email, [effectivePurchaseDate], async (tx) => {
      await tx.execute(sql`SELECT id FROM vendors WHERE id = ${vendorId} FOR UPDATE`);

      const [existingDup] = await tx
        .select({ id: purchases.id })
        .from(purchases)
        .where(and(eq(purchases.vendorId, vendorId), eq(purchases.invoiceNumber, billNumber)))
        .limit(1);
      if (existingDup) {
        return NextResponse.json(
          { error: `Purchase bill #${billNumber} already exists for vendor ${vendorRecord.name}.` },
          { status: 409 }
        );
      }

      const [lockedVendor] = await tx
        .select({ currentBalance: vendors.currentBalance })
        .from(vendors)
        .where(eq(vendors.id, vendorId))
        .limit(1);
      const currentBal = parseFloat(lockedVendor?.currentBalance || vendorRecord.currentBalance || '0');
      const newBalAfterBill = Number((currentBal + netTotal).toFixed(2));
      const finalBal = Number((newBalAfterBill - paid).toFixed(2));

      await tx.insert(purchases).values({
        id: purchaseId,
        invoiceNumber: billNumber,
        vendorId,
        vendorName: vendorRecord.name,
        branchId,
        subtotalAmount: subtotal.toFixed(2),
        discountMode,
        discountAmount: computedDiscount.toFixed(2),
        totalAmount: netTotal.toFixed(2),
        paidAmount: paid.toFixed(2),
        balanceDue: balanceDue.toFixed(2),
        paymentStatus,
        billAttachmentUrl: billAttachmentUrl || null,
        remarks: remarks?.trim() || null,
        purchaseDate: effectivePurchaseDate,
      });

      await tx.insert(purchaseItems).values(cleanItems.map(({ totalReceivedQty, ...rest }) => rest));

      const changes: string[] = [];
      for (const [prodId, agg] of stockAgg.entries()) {
        const billDiscountRatio =
          discountMode === 'percent'
            ? discountableSubtotal > 0
              ? computedDiscount / discountableSubtotal
              : 0
            : subtotal > 0
            ? computedDiscount / subtotal
            : 0;
        const paidForProduct = agg.billAmount;
        const totalPieces = agg.totalQty;
        const productDiscount =
          discountMode === 'percent'
            ? agg.discountableBillAmount * billDiscountRatio
            : agg.billAmount * billDiscountRatio;
        const netPaidForProduct = Math.max(0, paidForProduct - productDiscount);
        const effectiveLandedCost = Number(
          (totalPieces > 0 && paidForProduct > 0 ? netPaidForProduct / totalPieces : Number(agg.latestRate)).toFixed(2)
        ).toFixed(2);

        const [product] = await tx.select({name:products.name}).from(products).where(eq(products.id,prodId)).for('update');
        for (const item of cleanItems.filter(row => row.productId === prodId)) {
          const discount = discountMode === 'percent' && item.isFixedRate ? 0 : billDiscountRatio;
          const cost = Number(item.lineTotal) * (1-discount) / item.totalReceivedQty;
          const batches = await tx.execute(sql`select sum(remaining) qty, round(cost,2) cost from inventory_batches
            where product_id=${prodId} and remaining>0 and round(cost,2) is distinct from ${cost.toFixed(2)}::numeric
            group by round(cost,2) order by 2`);
          for (const batch of batches.rows)
            changes.push(`${product.name}: ${batch.qty} left at ${batch.cost == null ? 'unknown cost' : 'Rs. '+batch.cost}. Incoming: ${item.totalReceivedQty} at Rs. ${cost.toFixed(2)}.`);
          await tx.execute(sql`select fifo_move(${prodId},${purchaseId},${item.id},${item.totalReceivedQty},${cost})`);
        }
        await tx
          .update(products)
          .set({
            totalStock: sql`${products.totalStock} + ${agg.totalQty}`,
            status: sql`CASE WHEN ${products.totalStock} + ${agg.totalQty} <= 0 THEN 'Out of Stock' WHEN ${products.totalStock} + ${agg.totalQty} <= ${products.lowStockThreshold} THEN 'Low Stock' ELSE 'In Stock' END`,
            costPrice: effectiveLandedCost,
            updatedAt: new Date(),
          })
          .where(eq(products.id, prodId));
      }

      if (changes.length && JSON.stringify(body.confirmCosts) !== JSON.stringify(changes))
        return NextResponse.json({changes,error:'Review purchase costs before saving.'},{status:409});
      await tx.insert(vendorLedgerTransactions).values({
        id: `VTX-${crypto.randomUUID().slice(0, 12)}`,
        vendorId,
        purchaseId,
        transactionType: 'BILL',
        amount: netTotal.toFixed(2),
        balanceAfter: newBalAfterBill.toFixed(2),
        paymentMode: 'On Bill Credit',
        referenceNumber: billNumber,
        proofAttachmentUrl: billAttachmentUrl || null,
        description: `Purchase Bill #${billNumber} (${cleanItems.length} items received in ${branchId})${discNote} [by ${authCheck.user.email}]`,
        transactionDate: effectivePurchaseDate,
      });

      if (paid > 0 && immediateVtxId) {
        await tx.insert(vendorLedgerTransactions).values({
          id: immediateVtxId,
          vendorId,
          purchaseId,
          transactionType: 'PAYMENT',
          amount: paid.toFixed(2),
          balanceAfter: finalBal.toFixed(2),
          paymentMode: effectivePayMode,
          referenceNumber: `PAY-${billNumber}`,
          proofAttachmentUrl: null,
          description: `Immediate Payment against Bill #${billNumber} [by ${authCheck.user.email}]`,
          transactionDate: effectivePurchaseDate,
        });
      }

      await tx
        .update(vendors)
        .set({
          currentBalance: sql`${vendors.currentBalance} + ${netBalanceDelta.toFixed(2)}::numeric`,
        })
        .where(eq(vendors.id, vendorId));

      await rebuildVendorLedgerBalances(tx, vendorId);

      if (paid > 0 && paymentMode === 'Online / Bank' && bankAccountId && immediateVtxId) {
        await recordBankTransaction(tx, {
          bankAccountId,
          sourceType: 'Vendor Payout',
          referenceId: immediateVtxId,
          voucherNumber: `PAY-${billNumber}`,
          partyName: vendorRecord.name,
          description: `Immediate Payment against Bill #${billNumber}`,
          inflowAmount: 0,
          outflowAmount: paid,
          createdByUserId: authCheck.user.email,
          transactionDate: effectivePurchaseDate,
        });
      }

      const responsePayload = {
        purchase: {
          id: purchaseId,
          invoiceNumber: billNumber,
          vendorId,
          vendorName: vendorRecord.name,
          branchId,
          subtotalAmount: subtotal.toFixed(2),
          discountMode,
          discountAmount: computedDiscount.toFixed(2),
          totalAmount: netTotal.toFixed(2),
          paidAmount: paid.toFixed(2),
          balanceDue: balanceDue.toFixed(2),
          paymentStatus,
          purchaseDate: effectivePurchaseDate,
        },
        message: `Purchase Bill #${billNumber} recorded and ${cleanItems.length} items added to stock successfully!`,
      };

      return NextResponse.json(responsePayload);
    });
  } catch (error: any) {
    console.error('Error creating purchase:', error);
    return NextResponse.json({ error: 'Failed to record purchase' }, { status: 500 });
  }
}
