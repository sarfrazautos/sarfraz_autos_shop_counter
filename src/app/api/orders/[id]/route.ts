import crypto from 'node:crypto';
import { requireMasterAdmin, requirePermission } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db, getTxDb } from '@/db';
import {
  orders,
  orderItems,
  tradeSchemes,
  customers,
  customerLedgerTransactions,
  products,
  productBranchStock,
  couriers,
  courierLedgerTransactions,
} from '@/schema';
import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';
import type { OrderRecord } from '@/components/Orders/types';
import { isAllowedBlobUrl } from '@/lib/purchases/purchase-validation';
import { recordBankTransaction, reverseBankTransactionsByReference } from '@/lib/bank-ledger';

const patchOrderSchema = z.object({
  customerId: z.string().trim().max(50).optional(),
  orderType: z.enum(['Wholesale', 'Retail']).optional(),
  orderStatus: z.string().trim().max(40).optional(),
  status: z.string().trim().max(40).optional(),
  paymentMethod: z.string().trim().max(60).optional(),
  discountAmount: z.coerce.number().finite().min(0).max(100_000_000).optional(),
  shippingCharges: z.coerce.number().finite().min(0).max(1_000_000).optional(),
  cashReceived: z.coerce.number().finite().min(0).max(100_000_000).optional(),
  onlineReceived: z.coerce.number().finite().min(0).max(100_000_000).optional(),
  remarks: z.string().trim().max(1000).optional(),
  paymentProofUrl: z.string().trim().max(1000).nullable().optional().refine((v) => isAllowedBlobUrl(v), 'Invalid proof URL host'),
  bankAccountId: z.string().trim().max(50).nullable().optional(),
  bankAccountName: z.string().trim().max(100).nullable().optional(),
  items: z
    .array(
      z.object({
        id: z.string().trim().max(100).optional(),
        productId: z.string().trim().min(1).max(50),
        pricingTier: z.string().trim().max(50).optional(),
        unitRate: z.coerce.number().finite().min(0).max(10_000_000).optional(),
        isSchemeApplied: z.boolean().optional(),
        isFixedRate: z.boolean().optional(),
        quantity: z.coerce.number().int().min(1).max(100_000),
        freeQuantity: z.coerce.number().int().min(0).max(100_000).optional(),
      })
    )
    .min(1)
    .max(200)
    .optional(),
});

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authCheck = await requirePermission(req, ['orders', 'sale-returns']);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { id } = await params;
    // Strip '#' if provided
    const cleanId = id.replace(/^#/, '');

    const order = await db.query.orders.findFirst({
      where: (table, { or, eq }) => or(eq(table.id, cleanId), eq(table.invoiceNumber, cleanId)),
      with: {
        items: true,
        branch: true,
      },
    });

    if (!order) {
      return NextResponse.json(
        { success: false, error: 'Order not found' },
        { status: 404 }
      );
    }

    if (authCheck.user.userType === 'staff' && order.branchId !== authCheck.user.branchId) {
      return NextResponse.json(
        { success: false, error: 'Forbidden: Order belongs to another branch.' },
        { status: 403 }
      );
    }

    const o = order;

    // Fetch active trade schemes to reconstruct any free bonus units delivered
    const prodIds = Array.from(new Set(o.items.map((i) => i.productId)));
    const [activeSchemes, ledgerTx, custRec, orderProducts] = await Promise.all([
      db.query.tradeSchemes.findMany({
        where: eq(tradeSchemes.status, 'Active'),
      }),
      db.query.customerLedgerTransactions.findFirst({
        where: eq(customerLedgerTransactions.orderId, o.id),
      }),
      o.customerId && o.customerId !== 'walkin'
        ? db.query.customers.findFirst({
            where: eq(customers.id, o.customerId),
          })
        : Promise.resolve(null),
      prodIds.length > 0
        ? db.query.products.findMany({
            where: inArray(products.id, prodIds),
            columns: { id: true, wholesalePrice: true, retailPrice: true },
          })
        : Promise.resolve([]),
    ]);
    const schemeByProdId = new Map(activeSchemes.map((s) => [s.productId, s]));
    const prodRateById = new Map(orderProducts.map((p) => [p.id, p]));
    const openingBalance = ledgerTx
      ? Math.max(0, Number(ledgerTx.runningBalance || 0) - Number(ledgerTx.debitAmount || 0))
      : custRec
      ? Math.max(0, Number(custRec.currentBalance || 0))
      : 0;

    const itemsList = o.items.map((i) => {
      let freeQuantity = Number((i as any).freeQuantity) || 0;
      if (freeQuantity === 0) {
        const sch = schemeByProdId.get(i.productId);
        if (
          sch &&
          sch.schemeType === 'buy_x_get_y' &&
          sch.buyQuantity > 0 &&
          i.isSchemeApplied
        ) {
          freeQuantity = Math.floor(i.quantity / sch.buyQuantity) * sch.freeQuantity;
        }
      }

      const sch = schemeByProdId.get(i.productId);
      const catProd = prodRateById.get(i.productId);
      const standardRate = catProd
        ? Number(o.orderType === 'Retail' ? catProd.retailPrice || catProd.wholesalePrice : catProd.wholesalePrice || catProd.retailPrice)
        : Number(i.unitRate);

      return {
        id: i.id,
        productId: i.productId,
        name: i.productName,
        subLabel: `${i.sku} | ${i.bikeModel}`,
        quantity: i.quantity,
        rate: Number(i.unitRate),
        standardRate,
        pricingTier: i.pricingTier,
        total: Number(i.lineTotal),
        freeQuantity: freeQuantity > 0 ? freeQuantity : undefined,
        isSchemeApplied: Boolean(i.isSchemeApplied),
        isFixedRate: Boolean((i as { isFixedRate?: boolean }).isFixedRate),
        tradeScheme: sch
          ? {
              id: sch.id,
              title: sch.title,
              schemeType: sch.schemeType,
              buyQuantity: sch.buyQuantity,
              freeQuantity: sch.freeQuantity,
              netSchemeRate: sch.netSchemeRate ? Number(sch.netSchemeRate) : null,
              applicableTier: sch.applicableTier,
              status: sch.status,
            }
          : null,
      };
    });

    const totalQuantity = o.items.reduce((sum, item) => sum + item.quantity, 0);

    const d = o.createdAt;
    const dateFormatted = d.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    const timeFormatted = d.toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
    });

    const formatted: OrderRecord = {
      id: `#${o.invoiceNumber}`,
      invoiceNumber: o.invoiceNumber,
      customerId: o.customerId || null,
      customerName: o.customerName,
      customerCity: o.customerCity,
      customerAddress: `${o.customerCity}, Pakistan`,
      customerPhone: o.customerPhone || 'N/A',
      branchId: o.branchId,
      branchName: o.branch?.name || '1st Branch (Saddar - Main Counter)',
      branchShortName: o.branch?.shortName || 'Saddar Main',
      items: itemsList,
      totalQuantity,
      type: (o.orderType as any) || 'Wholesale',
      subtotalAmount: Number(o.subtotalAmount || o.totalAmount),
      totalAmount: Number(o.subtotalAmount || o.totalAmount),
      discountAmount: Number(o.discountAmount || 0),
      shippingCharges: Number(o.shippingCharges || 0),
      cashReceived: Number(o.cashReceived || 0),
      onlineReceived: Number(o.onlineReceived || 0),
      netBill: Number(o.totalAmount),
      openingBalance,
      finalBalance: Number(o.netBalanceAdded || 0),
      status: (o.orderStatus as any) || 'Completed',
      date: dateFormatted,
      dateTimeFull: `${dateFormatted.toUpperCase()} ${timeFormatted}`,
      paymentMethod: o.paymentMethod,
      paymentProofUrl: o.paymentProofUrl,
      godown: o.branch?.name?.toUpperCase() || 'SADDAR MAIN WORKSHOP',
      remarks: o.remarks || '',
    };

    return NextResponse.json({
      success: true,
      data: formatted,
    });
  } catch (error) {
    console.error('GET /api/orders/[id] error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch order details' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authCheck = await requireMasterAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { id } = await params;
    const cleanId = id.replace(/^#/, '');
    const body = await req.json();
    const parsed = patchOrderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid order update payload' },
        { status: 400 }
      );
    }
    const patch = parsed.data;

    const existing = await db.query.orders.findFirst({
      where: (table, { or, eq }) => or(eq(table.id, cleanId), eq(table.invoiceNumber, cleanId)),
      with: { items: true },
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'Order not found' },
        { status: 404 }
      );
    }

    const effectiveOrderType = patch.orderType ?? (existing.orderType === 'Retail' ? 'Retail' : 'Wholesale');
    const targetCustomerId = patch.customerId !== undefined ? patch.customerId || 'walkin' : existing.customerId;
    const branchId = existing.branchId;

    await getTxDb().transaction(async (tx) => {
      // 1. Recompute items & reconcile branch stock deltas if items are modified
      let computedSubtotal = Number(existing.subtotalAmount || 0);
      let itemsCount = existing.items.length;

      if (patch.items) {
        const productIds = Array.from(new Set(patch.items.map((it) => it.productId)));
        const [dbProducts, activeSchemes] = await Promise.all([
          tx.select().from(products).where(inArray(products.id, productIds)),
          tx
            .select()
            .from(tradeSchemes)
            .where(and(inArray(tradeSchemes.productId, productIds), eq(tradeSchemes.status, 'Active'))),
        ]);

        const prodMap = new Map(dbProducts.map((p) => [p.id, p]));
        const schemeMap = new Map(activeSchemes.map((s) => [s.productId, s]));

        for (const pid of productIds) {
          if (!prodMap.has(pid)) {
            throw new Error(`BAD_INPUT:Unknown product ID ${pid}`);
          }
        }

        const oldQtyByProd = new Map<string, number>();
        for (const oldItem of existing.items) {
          if (oldItem.productId) {
            const totalOld = (oldItem.quantity || 0) + (oldItem.freeQuantity || 0);
            oldQtyByProd.set(oldItem.productId, (oldQtyByProd.get(oldItem.productId) || 0) + totalOld);
          }
        }

        const newQtyByProd = new Map<string, number>();
        computedSubtotal = 0;

        const newItemRows = patch.items.map((it, idx) => {
          const dbProd = prodMap.get(it.productId)!;
          const scheme = schemeMap.get(it.productId);
          const useRetail = effectiveOrderType === 'Retail' || it.pricingTier === 'Retail';
          const baseRate = useRetail
            ? Number(dbProd.retailPrice)
            : Number(dbProd.wholesalePrice || dbProd.retailPrice);

          const wantsScheme = Boolean(it.isSchemeApplied) && Boolean(scheme);
          let effectiveRate = baseRate;
          let freeQty = typeof it.freeQuantity === 'number' ? it.freeQuantity : 0;
          let schemeRateStr: string | null = null;
          let tierLabel = useRetail ? 'Retail' : 'Wholesale';

          if (typeof it.unitRate === 'number' && Number.isFinite(it.unitRate) && it.unitRate > 0) {
            effectiveRate = Number(it.unitRate.toFixed(2));
            if (it.pricingTier === 'Net Scheme') {
              tierLabel = 'Net Scheme';
              schemeRateStr = effectiveRate.toFixed(2);
            }
          } else if (wantsScheme && scheme) {
            if (scheme.schemeType === 'net_rate' && scheme.netSchemeRate) {
              effectiveRate = Number(scheme.netSchemeRate);
              schemeRateStr = effectiveRate.toFixed(2);
              tierLabel = 'Net Scheme';
            } else if (scheme.schemeType === 'buy_x_get_y') {
              const buyQty = Math.max(1, Number(scheme.buyQuantity) || 10);
              const bonusPerSet = Math.max(0, Number(scheme.freeQuantity) || 0);
              if (it.pricingTier === 'Net Scheme') {
                effectiveRate = Number(((baseRate * buyQty) / (buyQty + bonusPerSet)).toFixed(2));
                schemeRateStr = effectiveRate.toFixed(2);
                tierLabel = 'Net Scheme';
              } else {
                if (it.freeQuantity === undefined) {
                  freeQty = Math.floor(it.quantity / buyQty) * bonusPerSet;
                }
                schemeRateStr = effectiveRate.toFixed(2);
              }
            } else if (scheme.schemeType === 'flat_discount' && scheme.netSchemeRate) {
              effectiveRate = Number(scheme.netSchemeRate);
              schemeRateStr = effectiveRate.toFixed(2);
            }
          }

          const lineTotal = Number((effectiveRate * it.quantity).toFixed(2));
          computedSubtotal = Number((computedSubtotal + lineTotal).toFixed(2));

          const needed = it.quantity + freeQty;
          newQtyByProd.set(dbProd.id, (newQtyByProd.get(dbProd.id) || 0) + needed);

          return {
            id: `OI-${existing.id}-${crypto.randomUUID().slice(0, 6)}-${idx + 1}`,
            orderId: existing.id,
            productId: dbProd.id,
            productName: dbProd.name,
            sku: dbProd.sku,
            bikeModel: dbProd.bikeModel,
            category: dbProd.category,
            unitRate: effectiveRate.toFixed(2),
            pricingTier: tierLabel,
            isSchemeApplied: Boolean(it.isSchemeApplied || wantsScheme || freeQty > 0),
            schemeRate: schemeRateStr,
            quantity: it.quantity,
            freeQuantity: freeQty,
            isFixedRate: Boolean(it.isFixedRate),
            lineTotal: lineTotal.toFixed(2),
          };
        });

        // Reconcile stock deltas per product (allows minus stock)
        const allAffectedProds = new Set([...oldQtyByProd.keys(), ...newQtyByProd.keys()]);
        for (const prodId of allAffectedProds) {
          const delta = (newQtyByProd.get(prodId) || 0) - (oldQtyByProd.get(prodId) || 0);
          if (delta !== 0) {
            const existingBs = await tx.query.productBranchStock.findFirst({
              where: and(
                eq(productBranchStock.productId, prodId),
                eq(productBranchStock.branchId, branchId)
              ),
            });
            if (existingBs) {
              await tx
                .update(productBranchStock)
                .set({
                  stockQuantity: sql`${productBranchStock.stockQuantity} - ${delta}`,
                  updatedAt: new Date(),
                })
                .where(eq(productBranchStock.id, existingBs.id));
            } else {
              await tx.insert(productBranchStock).values({
                id: `PBS-${crypto.randomUUID().slice(0, 12)}`,
                productId: prodId,
                branchId,
                stockQuantity: -delta,
                updatedAt: new Date(),
              });
            }
            await tx
              .update(products)
              .set({ totalStock: sql`${products.totalStock} - ${delta}`, updatedAt: new Date() })
              .where(eq(products.id, prodId));
          }
        }

        await tx.delete(orderItems).where(eq(orderItems.orderId, existing.id));
        await tx.insert(orderItems).values(newItemRows);
        itemsCount = newItemRows.length;
      }

      // 2. Server-side totals & payment balance recomputation
      const cleanDiscount =
        patch.discountAmount !== undefined
          ? Number(patch.discountAmount.toFixed(2))
          : Number(existing.discountAmount || 0);
      if (cleanDiscount > computedSubtotal) {
        throw new Error('BAD_INPUT:Discount amount cannot exceed subtotal.');
      }
      const cleanShipping =
        patch.shippingCharges !== undefined
          ? Number(patch.shippingCharges.toFixed(2))
          : Number(existing.shippingCharges || 0);
      const computedTotal = Math.max(0, Number((computedSubtotal - cleanDiscount + cleanShipping).toFixed(2)));
      const cleanCash =
        patch.cashReceived !== undefined ? Number(patch.cashReceived.toFixed(2)) : Number(existing.cashReceived || 0);
      const cleanOnline =
        patch.onlineReceived !== undefined
          ? Number(patch.onlineReceived.toFixed(2))
          : Number(existing.onlineReceived || 0);
      const totalPaid = Number((cleanCash + cleanOnline).toFixed(2));
      const computedChange = totalPaid > computedTotal ? Number((totalPaid - computedTotal).toFixed(2)) : 0;
      let newNetBalance = totalPaid < computedTotal ? Number((computedTotal - totalPaid).toFixed(2)) : 0;

      if (targetCustomerId === 'walkin') {
        if (newNetBalance > 1) {
          throw new Error('BAD_INPUT:Walk-in customers cannot have unpaid credit balance.');
        }
        newNetBalance = 0;
      }

      const targetCust =
        targetCustomerId && targetCustomerId !== 'walkin'
          ? await tx.query.customers.findFirst({ where: eq(customers.id, targetCustomerId) })
          : null;
      if (targetCustomerId !== 'walkin' && !targetCust) {
        throw new Error('BAD_INPUT:Selected customer does not exist.');
      }

      await tx
        .update(orders)
        .set({
          customerId: targetCustomerId,
          customerName: targetCust ? targetCust.name : 'Walk-in Retail Rider',
          customerPhone: targetCust ? targetCust.phone : '0300-0000000',
          customerCity: targetCust ? targetCust.city : 'Karachi',
          orderType: effectiveOrderType,
          orderStatus: patch.orderStatus ?? patch.status ?? existing.orderStatus,
          paymentMethod: patch.paymentMethod ?? existing.paymentMethod,
          subtotalAmount: computedSubtotal.toFixed(2),
          discountAmount: cleanDiscount.toFixed(2),
          shippingCharges: cleanShipping.toFixed(2),
          totalAmount: computedTotal.toFixed(2),
          cashReceived: cleanCash.toFixed(2),
          onlineReceived: cleanOnline.toFixed(2),
          changeReturned: computedChange.toFixed(2),
          netBalanceAdded: newNetBalance.toFixed(2),
          remarks: patch.remarks !== undefined ? patch.remarks : existing.remarks,
          paymentProofUrl:
            patch.paymentProofUrl !== undefined ? patch.paymentProofUrl : existing.paymentProofUrl,
          bankAccountId: patch.bankAccountId !== undefined ? patch.bankAccountId : existing.bankAccountId,
          bankAccountName: patch.bankAccountName !== undefined ? patch.bankAccountName : existing.bankAccountName,
        })
        .where(eq(orders.id, existing.id));

      // 3. Synchronize Customer Khata Ledger atomically
      const effectivePaidOnEdit = Math.min(cleanCash + cleanOnline, computedTotal);
      const existingLedgerTx = await tx.query.customerLedgerTransactions.findFirst({
        where: eq(customerLedgerTransactions.orderId, existing.id),
      });

      if (existingLedgerTx && existingLedgerTx.customerId !== targetCustomerId) {
        const oldNet = Number(existingLedgerTx.debitAmount || 0) - Number(existingLedgerTx.creditAmount || 0);
        if (existingLedgerTx.customerId !== 'walkin' && oldNet !== 0) {
          await tx
            .update(customers)
            .set({ currentBalance: sql`GREATEST(0, ${customers.currentBalance} - ${oldNet.toFixed(2)}::numeric)` })
            .where(eq(customers.id, existingLedgerTx.customerId));
        }
        await tx.delete(customerLedgerTransactions).where(eq(customerLedgerTransactions.id, existingLedgerTx.id));
      }

      if (!targetCust) {
        await tx
          .insert(customers)
          .values({
            id: 'walkin',
            name: 'Walk-in Retail Rider',
            phone: '0300-0000000',
            city: 'Karachi',
            customerType: 'Retail',
            paymentMethod: 'Cash',
            openingBalance: '0.00',
            currentBalance: '0.00',
          })
          .onConflictDoNothing();
      }

      const ledgerCustomerId = targetCust ? targetCust.id : 'walkin';
      const ledgerCreditAmount = targetCust ? effectivePaidOnEdit : computedTotal;
      const sameCustTx =
        existingLedgerTx && existingLedgerTx.customerId === ledgerCustomerId ? existingLedgerTx : null;

      if (sameCustTx) {
        const oldNet = Number(sameCustTx.debitAmount || 0) - Number(sameCustTx.creditAmount || 0);
        const diff = Number((newNetBalance - oldNet).toFixed(2));
        let postBal = targetCust ? Number(targetCust.currentBalance ?? 0) : 0;

        if (targetCust && diff !== 0) {
          const updatedCustRows = await tx
            .update(customers)
            .set({ currentBalance: sql`GREATEST(0, ${customers.currentBalance} + ${diff.toFixed(2)}::numeric)` })
            .where(eq(customers.id, targetCust.id))
            .returning({ currentBalance: customers.currentBalance });
          postBal = Number(updatedCustRows[0]?.currentBalance ?? 0);
        }

        await tx
          .update(customerLedgerTransactions)
          .set({
            debitAmount: computedTotal.toFixed(2),
            creditAmount: ledgerCreditAmount.toFixed(2),
            runningBalance: postBal.toFixed(2),
            description: `${targetCust ? 'Sale Invoice' : 'Walk-in Sale Invoice'} #${existing.invoiceNumber} (${itemsCount} items) [edited by ${authCheck.user.email}]`,
          })
          .where(eq(customerLedgerTransactions.id, sameCustTx.id));
      } else {
        let postBal = targetCust ? Number(targetCust.currentBalance ?? 0) : 0;
        if (targetCust && newNetBalance > 0) {
          const updatedCustRows = await tx
            .update(customers)
            .set({ currentBalance: sql`${customers.currentBalance} + ${newNetBalance.toFixed(2)}::numeric` })
            .where(eq(customers.id, targetCust.id))
            .returning({ currentBalance: customers.currentBalance });
          postBal = Number(updatedCustRows[0]?.currentBalance ?? 0);
        }

        await tx.insert(customerLedgerTransactions).values({
          id: `CLT-${crypto.randomUUID().slice(0, 12)}`,
          customerId: ledgerCustomerId,
          orderId: existing.id,
          voucherNumber: existing.invoiceNumber,
          transactionType: 'Sale Invoice',
          description: `${targetCust ? 'Sale Invoice' : 'Walk-in Sale Invoice'} #${existing.invoiceNumber} (${itemsCount} items) [edited by ${authCheck.user.email}]`,
          debitAmount: computedTotal.toFixed(2),
          creditAmount: ledgerCreditAmount.toFixed(2),
          runningBalance: postBal.toFixed(2),
          collectorName: 'Counter Cashier',
          proofUrl: patch.paymentProofUrl !== undefined ? patch.paymentProofUrl : existing.paymentProofUrl,
          transactionDate: existing.createdAt,
        });
      }

      // 4. Synchronize Bank Ledger for Online / Split payments
      await reverseBankTransactionsByReference(tx, existing.id);
      const effectiveBankId =
        patch.bankAccountId !== undefined ? patch.bankAccountId : existing.bankAccountId;
      if (cleanOnline > 0 && effectiveBankId) {
        await recordBankTransaction(tx, {
          bankAccountId: effectiveBankId,
          sourceType: 'POS Sale',
          referenceId: existing.id,
          voucherNumber: existing.invoiceNumber,
          partyName: targetCust ? targetCust.name : 'Walk-in Retail Rider',
          description: `Counter POS Online Payment — Inv #${existing.invoiceNumber}`,
          inflowAmount: cleanOnline,
          outflowAmount: 0,
          createdByUserId: authCheck.user.email,
          transactionDate: existing.createdAt,
        });
      }
    });

    return NextResponse.json({
      success: true,
      message: `Order #${existing.invoiceNumber} successfully updated`,
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('BAD_INPUT:')) {
      return NextResponse.json({ success: false, error: error.message.replace('BAD_INPUT:', '') }, { status: 400 });
    }
    if (error instanceof Error && error.message.startsWith('CONFLICT:')) {
      return NextResponse.json({ success: false, error: error.message.replace('CONFLICT:', '') }, { status: 409 });
    }
    console.error('PATCH /api/orders/[id] error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to update order' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authCheck = await requireMasterAdmin(req);
    if (authCheck.errorResponse) return authCheck.errorResponse;

    const { id } = await params;
    const cleanId = id.replace(/^#/, '');

    const order = await db.query.orders.findFirst({
      where: (table, { or, eq }) => or(eq(table.id, cleanId), eq(table.invoiceNumber, cleanId)),
      with: {
        items: true,
        branch: true,
      },
    });

    if (!order) {
      return NextResponse.json(
        { success: false, error: 'Order not found' },
        { status: 404 }
      );
    }

    if (authCheck.user.userType === 'staff' && order.branchId !== authCheck.user.branchId) {
      return NextResponse.json(
        { success: false, error: 'Forbidden: Order belongs to another branch.' },
        { status: 403 }
      );
    }

    // 1. Restore branch stock & totalStock if order was not already Cancelled
    if (order.orderStatus !== 'Cancelled' && order.items.length > 0) {
      const targetBranchId = order.branchId || 'main';
      for (const item of order.items) {
        if (!item.productId || item.productId === 'PRD-CUSTOM') continue;
        const restoreQty = (Number(item.quantity) || 0) + (Number(item.freeQuantity) || 0);
        if (restoreQty <= 0) continue;

        const branchRow = await db.query.productBranchStock.findFirst({
          where: and(
            eq(productBranchStock.productId, item.productId),
            eq(productBranchStock.branchId, targetBranchId)
          ),
        });
        if (branchRow) {
          await db
            .update(productBranchStock)
            .set({
              stockQuantity: branchRow.stockQuantity + restoreQty,
              updatedAt: new Date(),
            })
            .where(eq(productBranchStock.id, branchRow.id));
        }

        const prodRow = await db.query.products.findFirst({
          where: eq(products.id, item.productId),
        });
        if (prodRow) {
          const nextTotal = prodRow.totalStock + restoreQty;
          await db
            .update(products)
            .set({
              totalStock: nextTotal,
              status:
                nextTotal <= 0
                  ? 'Out of Stock'
                  : nextTotal <= prodRow.lowStockThreshold
                  ? 'Low Stock'
                  : 'In Stock',
              updatedAt: new Date(),
            })
            .where(eq(products.id, prodRow.id));
        }
      }
    }

    // 2. Remove linked customer ledger transactions and recalculate customer balance
    if (order.customerId) {
      await db
        .delete(customerLedgerTransactions)
        .where(
          and(
            eq(customerLedgerTransactions.customerId, order.customerId),
            or(
              eq(customerLedgerTransactions.orderId, order.id),
              and(
                eq(customerLedgerTransactions.voucherNumber, order.invoiceNumber),
                eq(customerLedgerTransactions.transactionType, 'Sale Invoice')
              )
            )
          )
        );

      const remainingTxs = await db.query.customerLedgerTransactions.findMany({
        where: eq(customerLedgerTransactions.customerId, order.customerId),
        orderBy: [asc(customerLedgerTransactions.transactionDate)],
      });

      let running = 0;
      for (const tx of remainingTxs) {
        running = order.customerId === 'walkin'
          ? 0
          : running + Number(tx.debitAmount || 0) - Number(tx.creditAmount || 0);
        await db
          .update(customerLedgerTransactions)
          .set({ runningBalance: running.toFixed(2) })
          .where(eq(customerLedgerTransactions.id, tx.id));
      }

      await db
        .update(customers)
        .set({ currentBalance: order.customerId === 'walkin' ? '0.00' : running.toFixed(2) })
        .where(eq(customers.id, order.customerId));
    }

    // 3. Remove linked courier ledger entries if COD
    if (order.courierId) {
      await db
        .delete(courierLedgerTransactions)
        .where(eq(courierLedgerTransactions.orderId, order.id));

      const remainingCourierTxs = await db.query.courierLedgerTransactions.findMany({
        where: eq(courierLedgerTransactions.courierId, order.courierId),
        orderBy: [asc(courierLedgerTransactions.transactionDate)],
      });
      let courierBal = 0;
      for (const ctx of remainingCourierTxs) {
        if (ctx.transactionType === 'SETTLEMENT') {
          courierBal = courierBal - Number(ctx.grossAmount || ctx.netAmount || 0);
        } else {
          courierBal = courierBal + Number(ctx.netAmount || 0);
        }
        await db
          .update(courierLedgerTransactions)
          .set({ runningBalance: courierBal.toFixed(2) })
          .where(eq(courierLedgerTransactions.id, ctx.id));
      }
      await db
        .update(couriers)
        .set({ currentBalance: courierBal.toFixed(2), updatedAt: new Date() })
        .where(eq(couriers.id, order.courierId));
    }

    // 4. Delete order (cascade deletes order items)
    await db.delete(orders).where(eq(orders.id, order.id));

    return NextResponse.json({
      success: true,
      message: `Order #${order.invoiceNumber} successfully deleted`,
    });
  } catch (error) {
    console.error('DELETE /api/orders/[id] error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to delete order' },
      { status: 500 }
    );
  }
}
