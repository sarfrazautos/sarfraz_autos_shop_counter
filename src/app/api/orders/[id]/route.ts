import { captureRewards } from "@/lib/orders/rewards";
import { invoiceGroups } from "@/lib/orders/group-storage";
import { allocateCash } from '@/lib/orders/cash-allocation';
import { claimPayment, paymentKeys, PaymentConflict } from '@/lib/payment-claims';
import { saleIssue, salePaymentMismatch } from "@/lib/payment-checks";
import { financialChange } from '@/lib/financial-history';
import { protectPayment } from '@/lib/courier-accounting';
import { checkOpenDays, ClosedDay } from '@/lib/security/idempotency';
import { SHOP_LABEL } from '@/lib/branch-config';
import { recordSnapshot } from '@/lib/orders/refund';
import { saleReturns } from '@/schema';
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
  couriers,
  courierLedgerTransactions,
} from '@/schema';
import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';
import type { OrderRecord } from '@/components/Orders/types';
import { isAllowedBlobUrl } from '@/lib/purchases/purchase-validation';
import { recordBankTransaction, reverseBankTransactionsByReference } from '@/lib/bank-ledger';
import { rebuildCustomerLedgerBalances } from '@/lib/customers/recalculate-customer-ledger';

const patchOrderSchema = z.object({
  editVersion: z.string().min(1, "Reload the invoice before editing.").max(20),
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
      extras: { editVersion: sql<string>`xmin::text`.as("edit_version") },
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
        where: and(
          eq(customerLedgerTransactions.orderId, o.id),
          eq(customerLedgerTransactions.transactionType, 'Sale Invoice')
        ),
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
      ? Number(
          (Number(ledgerTx.runningBalance || 0) - Number(ledgerTx.debitAmount || 0) + Number(ledgerTx.creditAmount || 0)).toFixed(2)
        )
      : custRec
      ? Number((Number(custRec.currentBalance || 0) - Number(o.netBalanceAdded || 0)).toFixed(2))
      : 0;

    const groupLines = await invoiceGroups(db,[o.id]);
    const itemsList = o.items.map((i) => {
      const freeQuantity = Number((i as any).freeQuantity) || 0;
      const sch = schemeByProdId.get(i.productId);
      const catProd = prodRateById.get(i.productId);
      const standardRate = catProd
        ? Number(o.orderType === 'Retail' ? catProd.retailPrice || catProd.wholesalePrice : catProd.wholesalePrice || catProd.retailPrice)
        : Number(i.unitRate);

      return {
        id: i.id,
        groupLine: groupLines.get(i.id),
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
      editVersion: o.editVersion,
      invoiceNumber: o.invoiceNumber,
      customerId: o.customerId || null,
      customerName: o.customerName,
      customerCity: o.customerCity,
      customerAddress: `${o.customerCity}, Pakistan`,
      customerPhone: o.customerPhone || 'N/A',
      branchId: o.branchId,
      branchName: SHOP_LABEL,
      branchShortName: SHOP_LABEL,
      items: itemsList,
      totalQuantity,
      type: (o.orderType as any) || 'Wholesale',
      subtotalAmount: Number(o.subtotalAmount || o.totalAmount),
      totalAmount: Number(o.subtotalAmount || o.totalAmount),
      discountAmount: Number(o.discountAmount || 0),
      shippingCharges: Number(o.shippingCharges || 0),
      cashReceived: Number(o.cashReceived || 0),
      changeReturned: Number(o.changeReturned || 0),
      onlineReceived: Number(o.onlineReceived || 0),
      netBill: Number(o.totalAmount),
      openingBalance,
      finalBalance: Number(o.netBalanceAdded || 0),
      status: (o.orderStatus as any) || 'Completed',
      date: dateFormatted,
      dateTimeFull: `${dateFormatted.toUpperCase()} ${timeFormatted}`,
      paymentMethod: o.paymentMethod,
      paymentProofUrl: o.paymentProofUrl,
      bankAccountId: o.bankAccountId || null,
      bankAccountName: o.bankAccountName || null,
      godown: SHOP_LABEL,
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
    const wasCancelled = existing.orderStatus === 'Cancelled';
    const nextStatus = patch.orderStatus ?? patch.status ?? existing.orderStatus;
    const isNowCancelled = nextStatus === 'Cancelled';
    const nextPaymentMethod = patch.paymentMethod ?? existing.paymentMethod;
    const mismatchIssue = salePaymentMismatch(nextPaymentMethod, patch.cashReceived, patch.onlineReceived, patch.bankAccountId);
    if (!isNowCancelled && mismatchIssue)
      return NextResponse.json({ success: false, error: mismatchIssue }, { status: 400 });
    const keys = !isNowCancelled && ['Online Transfer', 'Split (Cash + Online)'].includes(nextPaymentMethod)
      ? await paymentKeys(patch.paymentProofUrl === undefined ? existing.paymentProofUrl : patch.paymentProofUrl) : [];
    if (!isNowCancelled && nextPaymentMethod === 'COD / Courier' && !existing.courierId)
      return NextResponse.json({ success: false, error: 'A courier is required.' }, { status: 400 });
    const isCodCourier = nextPaymentMethod === 'COD / Courier' && Boolean(existing.courierId);

    await financialChange('Sale', existing.id, authCheck.user.email, async (tx) => {
      await checkOpenDays(tx, existing.createdAt);
      const lockCheck = await tx.execute(sql`SELECT id, xmin::text AS version FROM orders WHERE id = ${existing.id} FOR UPDATE`);
      if (!lockCheck.rows || lockCheck.rows.length === 0) {
        throw new Error('BAD_INPUT:Order was already deleted.');
      }
      if ((lockCheck.rows[0] as { version: string }).version !== patch.editVersion)
        throw new Error("CONFLICT:Another user changed this invoice. Reload and review it before saving.");
      if ((patch.items || patch.discountAmount !== undefined) && (await invoiceGroups(tx,[existing.id])).size) {
        const remaining = [...existing.items];
        const changed = patch.items && (patch.items.length !== remaining.length || patch.items.some(item => {
          const index = remaining.findIndex(old => old.productId === item.productId && old.quantity === item.quantity &&
            (item.unitRate === undefined || Number(old.unitRate) === item.unitRate) &&
            (item.freeQuantity === undefined || old.freeQuantity === item.freeQuantity) &&
            (item.isFixedRate === undefined || old.isFixedRate === item.isFixedRate) &&
            (item.isSchemeApplied === undefined || old.isSchemeApplied === item.isSchemeApplied) &&
            (item.pricingTier === undefined || old.pricingTier === item.pricingTier));
          if (index < 0) return true;
          remaining.splice(index,1);
          return false;
        }));
        if (changed || (patch.discountAmount !== undefined && patch.discountAmount !== Number(existing.discountAmount)))
          throw new Error("BAD_INPUT:Group invoice items and discounts are locked. Use a return for corrections.");
        patch.items = undefined;
      }
      await claimPayment(tx, existing.id, keys);
      const latest = await tx.query.orders.findFirst({ where: eq(orders.id, existing.id), with: { items: true } });
      if (!latest || recordSnapshot(latest) !== recordSnapshot(existing))
        throw new Error('BAD_INPUT:Invoice changed. Refresh before trying again.');
      if (await tx.query.saleReturns.findFirst({ where: eq(saleReturns.orderId, existing.id) })) {
        throw new Error('BAD_INPUT:Resolve linked returns or claims before changing this invoice.');
      }
      if (!wasCancelled && (patch.items || isNowCancelled))
        await tx.execute(sql`select fifo_sale(${existing.id},true,true)`);
      // 1. Recompute items & reconcile branch stock deltas
      let computedSubtotal = Number(existing.subtotalAmount || 0);
      let itemsCount = existing.items.length;

      const oldQtyByProd = new Map<string, number>();
      if (!wasCancelled) {
        for (const oldItem of existing.items) {
          if (oldItem.productId && oldItem.productId !== 'PRD-CUSTOM') {
            const totalOld = (oldItem.quantity || 0) + (oldItem.freeQuantity || 0);
            oldQtyByProd.set(oldItem.productId, (oldQtyByProd.get(oldItem.productId) || 0) + totalOld);
          }
        }
      }

      const newQtyByProd = new Map<string, number>();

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

          if (!isNowCancelled) {
            const needed = it.quantity + freeQty;
            newQtyByProd.set(dbProd.id, (newQtyByProd.get(dbProd.id) || 0) + needed);
          }

          return {
            id: `OI-${existing.id}-${crypto.randomUUID().slice(0, 6)}-${idx + 1}`,
            orderId: existing.id,
            productId: dbProd.id,
            saleUnitCost: existing.items.find(line => line.productId === dbProd.id)?.saleUnitCost
              ?? (existing.items.some(line => line.productId === dbProd.id) ? null : dbProd.costPrice),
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

        await tx.delete(orderItems).where(eq(orderItems.orderId, existing.id));
        await tx.insert(orderItems).values(newItemRows);
        await captureRewards(tx, existing.id, true);
        itemsCount = newItemRows.length;
      } else if (!isNowCancelled) {
        for (const oldItem of existing.items) {
          if (oldItem.productId && oldItem.productId !== 'PRD-CUSTOM') {
            const totalOld = (oldItem.quantity || 0) + (oldItem.freeQuantity || 0);
            newQtyByProd.set(oldItem.productId, (newQtyByProd.get(oldItem.productId) || 0) + totalOld);
          }
        }
      }

      if (!isNowCancelled && (patch.items || wasCancelled))
        await tx.execute(sql`select fifo_sale(${existing.id},false)`);
      // Reconcile stock deltas per product (allows minus stock)
      const allAffectedProds = new Set([...oldQtyByProd.keys(), ...newQtyByProd.keys()]);
      for (const prodId of allAffectedProds) {
        const delta = (newQtyByProd.get(prodId) || 0) - (oldQtyByProd.get(prodId) || 0);
        if (delta !== 0) {
          await tx
            .update(products)
            .set({ totalStock: sql`${products.totalStock} - ${delta}`, updatedAt: new Date(),
              status: sql`CASE WHEN ${products.totalStock} - ${delta} <= 0 THEN 'Out of Stock' WHEN ${products.totalStock} - ${delta} <= ${products.lowStockThreshold} THEN 'Low Stock' ELSE 'In Stock' END` })
            .where(eq(products.id, prodId));
        }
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
      const isCreditOrCod =
        nextPaymentMethod === 'Credit / Khata' ||
        nextPaymentMethod === 'On Credit / COD' ||
        isCodCourier;
      const isCashOnly = nextPaymentMethod === 'Cash on Counter' || nextPaymentMethod === 'Cash';
      const isOnlineOnly = nextPaymentMethod === 'Online Transfer';
      const rawCash =
        patch.cashReceived !== undefined ? Number(patch.cashReceived.toFixed(2)) : Number(existing.cashReceived || 0);
      const rawOnline =
        patch.onlineReceived !== undefined
          ? Number(patch.onlineReceived.toFixed(2))
          : Number(existing.onlineReceived || 0);
      const cleanCash = isCreditOrCod || isOnlineOnly ? 0 : rawCash;
      const cleanOnline = isCreditOrCod || isCashOnly ? 0 : rawOnline;
      const totalPaid = Number((cleanCash + cleanOnline).toFixed(2));
      if (!isNowCancelled) {
        const issue = saleIssue(nextPaymentMethod, cleanCash, cleanOnline, computedTotal,
          patch.bankAccountId === undefined ? existing.bankAccountId : patch.bankAccountId,
          patch.paymentProofUrl === undefined ? existing.paymentProofUrl : patch.paymentProofUrl);
        if (issue) throw new Error('BAD_INPUT:' + issue);
      }
      if (!isNowCancelled && cleanOnline > 0 && !(patch.bankAccountId !== undefined ? patch.bankAccountId : existing.bankAccountId))
        throw new Error('BAD_INPUT:Choose the receiving bank.');
      // Never turn change already returned on an older bill into a new collection.
      let previousCollection = existing.customerId === targetCustomerId && targetCustomerId !== 'walkin'
        ? Math.max(0, -Number(existing.netBalanceAdded)) : 0;
      if (wasCancelled && !isNowCancelled && existing.customerId === targetCustomerId && targetCustomerId !== 'walkin') {
        const retained = Number(existing.cashReceived) + Number(existing.onlineReceived) - Number(existing.changeReturned);
        const [customer] = await tx.select({ balance: customers.currentBalance }).from(customers)
          .where(eq(customers.id, targetCustomerId)).for('update');
        previousCollection = Math.max(0, Math.min(retained - Number(existing.totalAmount), Number(customer?.balance ?? 0)));
      }
      const allocation = allocateCash(computedTotal, cleanCash, cleanOnline, previousCollection);
      const computedChange = allocation.change;
      let newNetBalance =
        isNowCancelled || isCodCourier
          ? 0
          : allocation.balanceChange;

      if (targetCustomerId === 'walkin' && !isCodCourier && !isNowCancelled) {
        if (newNetBalance > 0) {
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

      const courierPct = Number(existing.courierDeductionPercent || 0);
      const nextCourierDeduction =
        !isNowCancelled && isCodCourier ? Number(((computedTotal * courierPct) / 100).toFixed(2)) : 0;
      const nextCourierNet =
        !isNowCancelled && isCodCourier ? Math.max(0, Number((computedTotal - nextCourierDeduction).toFixed(2))) : 0;

      await tx
        .update(orders)
        .set({
          customerId: targetCustomerId,
          customerName: targetCust ? targetCust.name : 'Walk-in Retail Rider',
          customerPhone: targetCust ? targetCust.phone : '0300-0000000',
          customerCity: targetCust ? targetCust.city : 'Karachi',
          orderType: effectiveOrderType,
          orderStatus: nextStatus,
          paymentMethod: nextPaymentMethod,
          subtotalAmount: computedSubtotal.toFixed(2),
          discountAmount: cleanDiscount.toFixed(2),
          shippingCharges: cleanShipping.toFixed(2),
          totalAmount: computedTotal.toFixed(2),
          cashReceived: cleanCash.toFixed(2),
          onlineReceived: cleanOnline.toFixed(2),
          changeReturned: computedChange.toFixed(2),
          netBalanceAdded: newNetBalance.toFixed(2),
          courierDeductionAmount: nextCourierDeduction.toFixed(2),
          courierNetReceivable: nextCourierNet.toFixed(2),
          remarks: patch.remarks !== undefined ? patch.remarks : existing.remarks,
          paymentProofUrl:
            patch.paymentProofUrl !== undefined ? patch.paymentProofUrl : existing.paymentProofUrl,
          bankAccountId: cleanOnline > 0 ? patch.bankAccountId ?? existing.bankAccountId : null,
          bankAccountName: cleanOnline > 0 ? patch.bankAccountName ?? existing.bankAccountName : null,
        })
        .where(eq(orders.id, existing.id));

      // 3. Synchronize Customer Khata Ledger atomically (scoped to Sale Invoice)
      const effectivePaidOnEdit = allocation.credit;
      const existingLedgerTx = await tx.query.customerLedgerTransactions.findFirst({
        where: and(
          eq(customerLedgerTransactions.orderId, existing.id),
          eq(customerLedgerTransactions.transactionType, 'Sale Invoice')
        ),
      });

      const oldCustId = existingLedgerTx?.customerId;
      if (isNowCancelled) {
        if (existingLedgerTx) {
          await tx.delete(customerLedgerTransactions).where(eq(customerLedgerTransactions.id, existingLedgerTx.id));
          if (oldCustId && oldCustId !== 'walkin') {
            await rebuildCustomerLedgerBalances(tx, oldCustId);
          }
        }
      } else {
        if (existingLedgerTx && oldCustId && oldCustId !== targetCustomerId) {
          await tx.delete(customerLedgerTransactions).where(eq(customerLedgerTransactions.id, existingLedgerTx.id));
          if (oldCustId !== 'walkin') {
            await rebuildCustomerLedgerBalances(tx, oldCustId);
          }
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
        const ledgerCreditAmount = !targetCust || isCodCourier ? computedTotal : effectivePaidOnEdit;
        const sameCustTx =
          existingLedgerTx && existingLedgerTx.customerId === ledgerCustomerId ? existingLedgerTx : null;

        if (sameCustTx) {
          await tx
            .update(customerLedgerTransactions)
            .set({
              debitAmount: computedTotal.toFixed(2),
              creditAmount: ledgerCreditAmount.toFixed(2),
              description: `${targetCust ? (isCodCourier ? 'COD Sale Invoice' : 'Sale Invoice') : 'Walk-in Sale Invoice'} #${existing.invoiceNumber} (${itemsCount} items) [edited by ${authCheck.user.email}]`,
            })
            .where(eq(customerLedgerTransactions.id, sameCustTx.id));
        } else {
          await tx.insert(customerLedgerTransactions).values({
            id: `CLT-${crypto.randomUUID().slice(0, 12)}`,
            customerId: ledgerCustomerId,
            orderId: existing.id,
            voucherNumber: existing.invoiceNumber,
            transactionType: 'Sale Invoice',
            description: `${targetCust ? (isCodCourier ? 'COD Sale Invoice' : 'Sale Invoice') : 'Walk-in Sale Invoice'} #${existing.invoiceNumber} (${itemsCount} items) [edited by ${authCheck.user.email}]`,
            debitAmount: computedTotal.toFixed(2),
            creditAmount: ledgerCreditAmount.toFixed(2),
            runningBalance: '0.00',
            collectorName: 'Counter Cashier',
            proofUrl: patch.paymentProofUrl !== undefined ? patch.paymentProofUrl : existing.paymentProofUrl,
            transactionDate: existing.createdAt,
          });
        }

        if (targetCust) {
          await rebuildCustomerLedgerBalances(tx, targetCust.id);
        }
      }

      // 4. Synchronize Courier COD Ledger if order had/has a courier
      if (existing.courierId) {
        await protectPayment(tx, existing.courierId, existing.id, isNowCancelled || !isCodCourier ? undefined : nextCourierNet);
        if (isNowCancelled || !isCodCourier) {
          await tx
            .delete(courierLedgerTransactions)
            .where(eq(courierLedgerTransactions.orderId, existing.id));
        } else {
          const existingCourierTx = await tx.query.courierLedgerTransactions.findFirst({
            where: eq(courierLedgerTransactions.orderId, existing.id),
          });
          if (existingCourierTx) {
            await tx
              .update(courierLedgerTransactions)
              .set({
                grossAmount: computedTotal.toFixed(2),
                deductionAmount: nextCourierDeduction.toFixed(2),
                netAmount: nextCourierNet.toFixed(2),
              })
              .where(eq(courierLedgerTransactions.id, existingCourierTx.id));
          } else if (nextCourierNet > 0) {
            await tx.insert(courierLedgerTransactions).values({
              id: 'CTX-' + crypto.randomUUID().slice(0, 12),
              courierId: existing.courierId, orderId: existing.id, invoiceNumber: existing.invoiceNumber,
              transactionType: 'COD_DISPATCH', grossAmount: computedTotal.toFixed(2),
              deductionPercent: existing.courierDeductionPercent, deductionAmount: nextCourierDeduction.toFixed(2),
              netAmount: nextCourierNet.toFixed(2), runningBalance: '0.00',
              description: 'Restored COD invoice ' + existing.invoiceNumber, transactionDate: existing.createdAt,
            });
          }
        }
        const remainingCourierTxs = await tx.query.courierLedgerTransactions.findMany({
          where: eq(courierLedgerTransactions.courierId, existing.courierId),
          orderBy: [asc(courierLedgerTransactions.transactionDate), asc(courierLedgerTransactions.id)],
        });
        let courierBal = 0;
        for (const ctx of remainingCourierTxs) {
          courierBal =
            ctx.transactionType === 'SETTLEMENT'
              ? Number((courierBal - Number(ctx.grossAmount || ctx.netAmount || 0)).toFixed(2))
              : Number((courierBal + Number(ctx.netAmount || 0)).toFixed(2));
          await tx
            .update(courierLedgerTransactions)
            .set({ runningBalance: courierBal.toFixed(2) })
            .where(eq(courierLedgerTransactions.id, ctx.id));
        }
        if (courierBal < 0) throw new Error('BAD_INPUT:Resolve courier settlements before reducing the invoice.');
        await tx
          .update(couriers)
          .set({ currentBalance: courierBal.toFixed(2), updatedAt: new Date() })
          .where(eq(couriers.id, existing.courierId));
      }

      // 5. Synchronize Bank Ledger for Online / Split payments
      await reverseBankTransactionsByReference(tx, existing.id);
      const effectiveBankId =
        patch.bankAccountId !== undefined ? patch.bankAccountId : existing.bankAccountId;
      if (!isNowCancelled && cleanOnline > 0 && effectiveBankId) {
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
    if (error instanceof PaymentConflict) return NextResponse.json({ success: false, error: error.message }, { status: 409 });
    if (error instanceof ClosedDay) return error.response();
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

    await financialChange('Sale', order.id, authCheck.user.email, async (tx) => {
      await checkOpenDays(tx, order.createdAt);
      const lockCheck = await tx.execute(sql`SELECT id, order_status, xmin::text AS version FROM orders WHERE id = ${order.id} FOR UPDATE`);
      if (!lockCheck.rows || lockCheck.rows.length === 0) {
        throw new Error('ORDER_ALREADY_DELETED');
      }
      if ((lockCheck.rows[0] as { version: string }).version !== req.headers.get("x-invoice-version"))
        throw new Error("BAD_INPUT:This invoice changed. Reload and review it before deleting.");
      const latest = await tx.query.orders.findFirst({ where: eq(orders.id, order.id), with: { items: true, branch: true } });
      if (!latest || recordSnapshot(latest) !== recordSnapshot(order))
        throw new Error('BAD_INPUT:Invoice changed. Refresh before trying again.');
      if (await tx.query.saleReturns.findFirst({ where: eq(saleReturns.orderId, order.id) })) {
        throw new Error('LINKED_RETURN');
      }
      const lockedOrderStatus = String((lockCheck.rows[0] as { order_status?: string }).order_status || order.orderStatus);
      // 1. Restore branch stock & totalStock if order was not already Cancelled
      if (lockedOrderStatus !== 'Cancelled' && order.items.length > 0) {
        await tx.execute(sql`select fifo_sale(${order.id},true,true)`);
        for (const item of order.items) {
          if (!item.productId || item.productId === 'PRD-CUSTOM') continue;
          const restoreQty = (Number(item.quantity) || 0) + (Number(item.freeQuantity) || 0);
          if (restoreQty <= 0) continue;

          await tx.update(products).set({
            totalStock: sql`${products.totalStock} + ${restoreQty}`,
            updatedAt: new Date(),
            status: sql`CASE WHEN ${products.totalStock} + ${restoreQty} <= 0 THEN 'Out of Stock' WHEN ${products.totalStock} + ${restoreQty} <= ${products.lowStockThreshold} THEN 'Low Stock' ELSE 'In Stock' END`,
          }).where(eq(products.id, item.productId));
        }
      }

      // 2. Remove linked Sale Invoice customer ledger transactions (preserve Return Adjustment rows) & rebuild balance
      if (order.customerId) {
        await tx
          .delete(customerLedgerTransactions)
          .where(
            and(
              eq(customerLedgerTransactions.customerId, order.customerId),
              eq(customerLedgerTransactions.transactionType, 'Sale Invoice'),
              or(
                eq(customerLedgerTransactions.orderId, order.id),
                eq(customerLedgerTransactions.voucherNumber, order.invoiceNumber)
              )
            )
          );

        if (order.customerId !== 'walkin') {
          await rebuildCustomerLedgerBalances(tx, order.customerId);
        }
      }

      // 3. Reverse linked Bank Ledger transactions for Online / Split orders
      await reverseBankTransactionsByReference(tx, order.id);

      // 4. Remove linked courier ledger entries if COD
      if (order.courierId) {
        await protectPayment(tx, order.courierId, order.id);
        await tx
          .delete(courierLedgerTransactions)
          .where(eq(courierLedgerTransactions.orderId, order.id));

        const remainingCourierTxs = await tx.query.courierLedgerTransactions.findMany({
          where: eq(courierLedgerTransactions.courierId, order.courierId),
          orderBy: [asc(courierLedgerTransactions.transactionDate), asc(courierLedgerTransactions.id)],
        });
        let courierBal = 0;
        for (const ctx of remainingCourierTxs) {
          if (ctx.transactionType === 'SETTLEMENT') {
            courierBal = Number((courierBal - Number(ctx.grossAmount || ctx.netAmount || 0)).toFixed(2));
          } else {
            courierBal = Number((courierBal + Number(ctx.netAmount || 0)).toFixed(2));
          }
          await tx
            .update(courierLedgerTransactions)
            .set({ runningBalance: courierBal.toFixed(2) })
            .where(eq(courierLedgerTransactions.id, ctx.id));
        }
        if (courierBal < 0) throw new Error('BAD_INPUT:Resolve courier settlements before reducing the invoice.');
        await tx
          .update(couriers)
          .set({ currentBalance: courierBal.toFixed(2), updatedAt: new Date() })
          .where(eq(couriers.id, order.courierId));
      }

      // 5. Delete order (cascade deletes order items)
      await tx.delete(orders).where(eq(orders.id, order.id));
    });

    return NextResponse.json({
      success: true,
      message: `Order #${order.invoiceNumber} successfully deleted`,
    });
  } catch (error) {
    if (error instanceof ClosedDay) return error.response();
    if (error instanceof Error && error.message.startsWith('BAD_INPUT:'))
      return NextResponse.json({ success: false, error: error.message.slice(10) }, { status: 400 });
    if (error instanceof Error && error.message === 'LINKED_RETURN') {
      return NextResponse.json({ success: false, error: 'Resolve linked returns or claims before deleting this invoice.' }, { status: 409 });
    }
    if (error instanceof Error && error.message === 'ORDER_ALREADY_DELETED') {
      return NextResponse.json({ success: false, error: 'Order already deleted' }, { status: 404 });
    }
    console.error('DELETE /api/orders/[id] error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to delete order' },
      { status: 500 }
    );
  }
}
